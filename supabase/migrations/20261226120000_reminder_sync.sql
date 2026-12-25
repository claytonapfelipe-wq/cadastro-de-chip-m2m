-- Preferências individuais. Nenhum envio é habilitado por padrão.
create table public.reminder_preferences (
 owner_id uuid primary key references public.profiles(id),
 defaults jsonb,
 push_enabled boolean not null default false,
 enabled_at timestamptz
);
create table public.team_reminder_settings (
 task_id uuid primary key references public.daily_tasks(id),
 owner_id uuid not null references public.profiles(id),
 minutes integer not null check(minutes in (0,15,30,60,120,240,1440)),
 high boolean not null,
 next_at timestamptz
);
create index team_reminder_owner on public.team_reminder_settings(owner_id);
alter table public.reminder_preferences enable row level security;
alter table public.team_reminder_settings enable row level security;
revoke all on public.reminder_preferences,public.team_reminder_settings from public,anon,authenticated;

create function public.reminder_sync(p_change jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d jsonb:=p_change->'defaults'; t uuid; m integer; h boolean; enabled boolean;
begin
 if u is null or public.is_active_user(u) is not true then raise insufficient_privilege; end if;
 if d is not null then
   if (jsonb_typeof(d)='object' and d->>'remind_time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     and (d->>'reminder_interval_minutes')::integer between 15 and 1440
     and (d->>'reminder_limit')::integer between 1 and 20) is not true then raise invalid_parameter_value; end if;
   insert into public.reminder_preferences(owner_id,defaults) values(u,jsonb_build_object(
     'remind_time',d->>'remind_time','reminder_interval_minutes',(d->>'reminder_interval_minutes')::int::text,
     'reminder_limit',(d->>'reminder_limit')::int::text))
   on conflict(owner_id) do update set defaults=excluded.defaults;
 end if;
 if p_change ? 'push' then
   if jsonb_typeof(p_change->'push') <> 'boolean' then raise invalid_parameter_value; end if;
   enabled:=(p_change->>'push')::boolean;
   insert into public.reminder_preferences(owner_id,push_enabled,enabled_at) values(u,enabled,now())
   on conflict(owner_id) do update set push_enabled=excluded.push_enabled,enabled_at=now();
 end if;
 if p_change ? 'task' then
   t:=(p_change->>'task')::uuid;
   perform 1 from public.daily_tasks where id=t and not personal and claimed_by=u and status='pendente' for update;
   if not found then raise insufficient_privilege; end if;
   m:=(p_change->>'minutes')::integer;
   h:=(p_change->>'high')::boolean;
   insert into public.team_reminder_settings as s values(t,u,m,h,now()+make_interval(mins=>m))
   on conflict(task_id) do update set owner_id=u,minutes=m,high=h,
     next_at=case when s.owner_id=u and s.minutes=m then s.next_at else excluded.next_at end;
 end if;
 return jsonb_build_object('defaults',(select defaults from public.reminder_preferences where owner_id=u),
   'push',coalesce((select push_enabled from public.reminder_preferences where owner_id=u),false),
   'tasks',coalesce((select jsonb_object_agg(s.task_id,jsonb_build_object('minutes',s.minutes,'high',s.high))
    from public.team_reminder_settings s join public.daily_tasks a on a.id=s.task_id
    where s.owner_id=u and a.claimed_by=u and not a.personal and a.status='pendente'),'{}'::jsonb));
end $$;
revoke all on function public.reminder_sync(jsonb) from public,anon;
grant execute on function public.reminder_sync(jsonb) to authenticated;

create function public.stop_team_reminders() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.team_reminder_settings set minutes=0,high=false,next_at=null where task_id=new.id;
 return new;
end $$;
revoke all on function public.stop_team_reminders() from public,anon,authenticated;
create trigger stop_team_reminders after update on public.daily_tasks for each row
 when (old.claimed_by is distinct from new.claimed_by or old.status is distinct from new.status)
 execute function public.stop_team_reminders();

-- Reserva por lote. Um único processo por rodada, sem expor tokens ao cliente.
create table public.reminder_push_claims(notice_id uuid primary key);
alter table public.reminder_push_claims enable row level security;
revoke all on public.reminder_push_claims from public,anon,authenticated;
create function public.claim_reminder_push() returns table(device_token text,destination text)
language sql security definer set search_path='' as $$
 with eligible as (
  select p.owner_id,p.enabled_at from public.reminder_preferences p
  where p.push_enabled and public.is_active_user(p.owner_id)
  and exists(select 1 from public.push_devices d where d.active and d.user_id=p.owner_id)
 ), agenda as (
 select n.id,n.target_user from public.admin_notices n join eligible e on e.owner_id=n.target_user
 join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
 where n.private_notice and n.href='/agenda' and n.created_by=n.target_user and r.read_at is null
 and n.created_at>=greatest(now()-interval '5 minutes',e.enabled_at)
 and n.cancela_em>now() and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)
 order by n.created_at limit 60
 ), claimed as (
 insert into public.reminder_push_claims select id from agenda on conflict do nothing returning notice_id
 ), team as (
 update public.team_reminder_settings s set next_at=now()+make_interval(mins=>s.minutes)
 from public.daily_tasks t,eligible e where t.id=s.task_id and e.owner_id=s.owner_id
 and t.claimed_by=s.owner_id and not t.personal and t.status='pendente'
 and s.minutes>0 and s.next_at<=now()
 returning s.owner_id
 ), recipients as (
 select target_user as uid,'/agenda' as path from agenda join claimed on notice_id=id
 union select owner_id,'/tarefas' from team
 )
 select distinct d.token::text,r.path from recipients r join public.push_devices d on d.user_id=r.uid where d.active
$$;
revoke all on function public.claim_reminder_push() from public,anon,authenticated;
grant execute on function public.claim_reminder_push() to service_role;
