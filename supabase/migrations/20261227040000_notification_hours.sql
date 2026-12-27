-- Calendário de avisos independente dos prazos de conferência e da jornada de vendas.
create function public.notification_open(at_time timestamptz default clock_timestamp())
returns boolean language sql stable strict security definer set search_path='' as $$
  select extract(isodow from local_at) <= 5
     and local_at::time >= time '09:00' and local_at::time < time '18:00'
     and to_char(local_at,'MM-DD') <> '02-11'
     and not exists (select from public.base_national_holidays(extract(year from local_at)::int) h
                       where h.day=local_at::date)
  from (select at_time at time zone 'America/Sao_Paulo' local_at) t
$$;
revoke all on function public.notification_open(timestamptz) from public,anon;
grant execute on function public.notification_open(timestamptz) to authenticated,service_role;

-- Uma ocorrência de cada lembrete. O intervalo recomeça no envio, sem avançar
-- contadores durante o silêncio. Os alertas de estoque e tarefas são recalculados.
do $guards$
declare item record; def text; changed text; fn regprocedure;
begin
 for item in select * from (values
   ('dispatch_personal_reminders', 'jsonb_build_object(''avisos_internos'',0)'),
   ('consume_reminder_tick', 'false'),
   ('dispatch_email_queue', 'jsonb_build_object(''enfileirados'',0,''motivo'',''Fora do horário de notificações'')'),
   ('pending_notifications', '''[]''::jsonb'),
   ('push_active_tokens', '''[]''::jsonb'),
   ('alertar_tarefas_pendentes', 'jsonb_build_object(''enviadas'',0)'),
   ('gerar_avisos_estoque', 'jsonb_build_object(''gerados'',0)'),
   ('gerar_aviso_sem_venda', 'jsonb_build_object(''gerados'',0)')
 ) as guards(name, fallback)
 loop
   select oid::regprocedure into strict fn from pg_proc
    where pronamespace='public'::regnamespace and proname=item.name and prosecdef;
   def:=pg_get_functiondef(fn);
   changed:=regexp_replace(def,'\mBEGIN\M', 'BEGIN IF NOT public.notification_open() THEN RETURN '||item.fallback||'; END IF;', 'i');
   if changed=def then raise exception 'Função inesperada: %', fn; end if;
   if item.name='dispatch_email_queue' then
     -- A janela substitui a antiga pausa de almoço e protege também os fins de semana.
     changed:=regexp_replace(changed,'-- Respeitar janela de envio externa.*?END IF;', '', 'i');
     changed:=replace(changed,'where o.status=''pendente'' and o.channel=''email''',
       'where o.status=''pendente'' and o.channel=''email'' and not exists (select from public.notification_dispatch nd where nd.outbox_id=o.id)');
   end if;
   execute changed;
 end loop;
end $guards$;

-- Recados e atribuições fora de hora mantêm destinatários, leitura e cancelamento.
alter table public.admin_notices add column notify_after timestamptz;
create index pending_deferred_notices on public.admin_notices(notify_after)
  where notify_after is not null;
create function public.defer_notice() returns trigger language plpgsql security definer set search_path='' as $$
declare d date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 if public.notification_open() then return new; end if;
 loop
   new.notify_after := (d + time '09:00') at time zone 'America/Sao_Paulo';
   exit when new.notify_after > clock_timestamp() and public.notification_open(new.notify_after);
   d:=d+1;
 end loop;
 if new.cancela_em > new.created_at then
   new.cancela_em:=new.notify_after+(new.cancela_em-new.created_at);
 end if;
 return new;
end $$;
create trigger defer_notice before insert on public.admin_notices
 for each row execute function public.defer_notice();

-- O sino continua disponível para consulta. Não apresentar nem limpar avisos futuros.
do $bell$
declare fn text; def text; changed text;
begin
 foreach fn in array array['my_admin_notices','my_admin_notices_pendentes','mark_all_admin_notices_read'] loop
  def:=pg_get_functiondef(('public.'||fn||'()')::regprocedure);
  if fn='mark_all_admin_notices_read' then
    changed:=replace(def,'where user_id = auth.uid() and read_at is null',
      'where user_id = auth.uid() and read_at is null and not exists (select from public.admin_notices n where n.id=notice_id and n.notify_after>now())');
  else
    changed:=replace(def,'where l.user_id = auth.uid()', 'where l.user_id = auth.uid() and (n.notify_after is null or n.notify_after<=now())');
  end if;
  if changed=def then raise exception 'Sino incompatível: %',fn; end if;
  execute changed;
 end loop;
end $bell$;

-- Eventos de tempo real são sinais efêmeros. Consolidar por destinatário, sem copiar conteúdo.
create table public.deferred_pings(target_user uuid references public.profiles(id) on delete cascade,
  unique nulls not distinct(target_user));
alter table public.deferred_pings enable row level security;
revoke all on public.deferred_pings from public,anon,authenticated;
create function public.defer_ping() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if public.notification_open() then
   -- O sino guarda cada item. Um único sinal por pessoa por lote da agenda.
   if new.kind='lembrete' and exists (
     select from public.realtime_pings p where p.kind='lembrete'
       and p.target_user=new.target_user and p.created_at=now()
   ) then return null; end if;
   return new;
 end if;
 insert into public.deferred_pings values(new.target_user) on conflict do nothing;
 return null;
end $$;
create trigger defer_ping before insert on public.realtime_pings
 for each row execute function public.defer_ping();
revoke all on function public.defer_ping(),public.defer_notice() from public,anon,authenticated;

-- Apenas mensagens ainda válidas e não lidas, agrupadas por destino.
create view public.deferred_push_targets with (security_invoker=true) as
 select n.id,r.user_id,case when n.href like '/tarefas?foco=%' then '/tarefas' else '/painel' end path
 from public.admin_notices n join public.admin_notice_reads r on r.notice_id=n.id
 where n.notify_after<=now() and n.cancela_em>now() and r.read_at is null
 and ('push'=any(n.channels) or (n.private_notice and n.href like '/tarefas?foco=%'))
 and public.is_active_user(r.user_id)
 and exists(select from public.push_devices d where d.active and d.user_id=r.user_id)
 and not exists(select from public.reminder_push_claims c where c.notice_id=n.id);
revoke all on public.deferred_push_targets from public,anon,authenticated;

-- A janela de cinco minutos de um aviso ainda não reservado pausa às 18h.
create function public.notification_cutoff() returns timestamptz
language plpgsql stable security definer set search_path='' as $$
declare t timestamp:=now() at time zone 'America/Sao_Paulo'; d date:=t::date;
begin
 if t::time >= time '09:05' or t::time < time '09:00' then return now()-interval '5 minutes'; end if;
 loop
   d:=d-1;
   exit when public.notification_open((d+time '12:00') at time zone 'America/Sao_Paulo');
 end loop;
 return (d+time '17:55'+(t::time-time '09:00')) at time zone 'America/Sao_Paulo';
end $$;
revoke all on function public.notification_cutoff() from public,anon,authenticated;

create or replace function public.queue_reminder_push() returns void
language plpgsql security definer set search_path='' as $$
declare v_ticket uuid; v_request bigint;
begin
  if not public.notification_open() then return; end if;
  with pending as (delete from public.deferred_pings returning target_user)
  insert into public.realtime_pings(kind,target_user,title,body,href)
   select 'aviso_admin',target_user,'CarBlock','Confira os avisos pendentes no sino.','/painel'
   from pending where target_user is null or (public.is_active_user(target_user)
     and not exists(select from pending where target_user is null));
  delete from public.reminder_ticks where issued_at<now()-interval '1 day';
  if not exists(select from public.deferred_push_targets) and not public.reactivation_due() and not public.team_hourly_due() and not exists (
    select from public.reminder_preferences p
    where p.push_enabled and public.is_active_user(p.owner_id)
      and exists(select from public.push_devices d where d.active and d.user_id=p.owner_id)
      and (exists(select from public.team_reminder_settings s
                  join public.daily_tasks t on t.id=s.task_id and t.claimed_by=s.owner_id
                  where s.owner_id=p.owner_id and s.minutes>0 and s.next_at<=now() and t.status='pendente' and public.team_task_visible(t))
        or exists(select from public.admin_notices n
          join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
          where n.target_user=p.owner_id and n.private_notice and n.href='/agenda'
            and n.created_by=n.target_user and r.read_at is null and n.cancela_em>now()
            and n.created_at>=greatest(public.notification_cutoff(),p.enabled_at)
            and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)))
  ) then return; end if;
  insert into public.reminder_ticks default values returning ticket into v_ticket;
  select net.http_post(
    url:='https://zebkdaihkkcjikndaduo.supabase.co/functions/v1/reminder-push',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('ticket',v_ticket),timeout_milliseconds:=45000
  ) into v_request;
  update public.reminder_ticks set request_id=v_request where ticket=v_ticket;
end
$$;

create or replace function public.claim_reminder_push()
returns table(device_token text,destination text)
language plpgsql security definer set search_path='' as $$
begin
 if not public.notification_open() then return; end if;
 return query
 with deferred as (
 insert into public.reminder_push_claims(notice_id)
 select distinct id from public.deferred_push_targets on conflict do nothing returning notice_id
 ), eligible as (
  select p.owner_id,p.enabled_at from public.reminder_preferences p
  where p.push_enabled and public.is_active_user(p.owner_id)
  and exists(select 1 from public.push_devices d where d.active and d.user_id=p.owner_id)
 ), agenda as (
 select n.id,n.target_user from public.admin_notices n join eligible e on e.owner_id=n.target_user
 join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
 where n.private_notice and n.href='/agenda' and n.created_by=n.target_user and r.read_at is null
 and n.created_at>=greatest(public.notification_cutoff(),e.enabled_at)
 and n.cancela_em>now() and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)
 order by n.created_at limit 60
 ), claimed as (
 insert into public.reminder_push_claims select id from agenda on conflict do nothing returning notice_id
 ), team as (
 update public.team_reminder_settings s set next_at=now()+make_interval(mins=>s.minutes)
 from public.daily_tasks t,eligible e where t.id=s.task_id and e.owner_id=s.owner_id
 and t.claimed_by=s.owner_id and public.team_task_visible(t) and t.status='pendente'
 and s.minutes>0 and s.next_at<=now()
 returning s.owner_id
 ), hourly as (
 update public.team_hourly_clock set next_at=now()+interval '1 hour'
 where next_at<=now() and public.team_hourly_due() returning singleton
 ), daily as (
 update public.reactivation_tracking t set last_reminded=(now() at time zone 'America/Sao_Paulo')::date
 from public.chips c where c.id=t.chip_id and c.status='reativacao_solicitada'
 and c.reactivation_requested_at=t.requested_at and public.reactivation_due()
 and t.last_reminded is distinct from (now() at time zone 'America/Sao_Paulo')::date
 returning t.id
 ), recipients as (
 select p.id as uid,'/reativacao' as path from public.profiles p where exists(select from daily) and public.is_active_user(p.id)
 union
 select p.id as uid,'/tarefas' as path from public.profiles p cross join hourly where public.is_active_user(p.id)
 union
 select target_user as uid,'/agenda' as path from agenda join claimed on notice_id=id
 union select owner_id,'/tarefas' from team
 union select p.user_id,p.path from public.deferred_push_targets p join deferred x on x.notice_id=p.id
 )
 select distinct d.token::text,r.path from recipients r join public.push_devices d on d.user_id=r.uid where d.active
;
end $$;
revoke all on function public.claim_reminder_push(), public.queue_reminder_push() from public,anon,authenticated;
grant execute on function public.claim_reminder_push() to service_role;
