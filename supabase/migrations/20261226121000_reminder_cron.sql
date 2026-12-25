-- Executar após reminder_sync e a instalação da função reminder-push.
create table public.reminder_ticks (
  ticket uuid primary key default gen_random_uuid(),
  issued_at timestamptz not null default clock_timestamp(),
  consumed_at timestamptz,
  request_id bigint
);
alter table public.reminder_ticks enable row level security;
revoke all on public.reminder_ticks from public,anon,authenticated,service_role;

create function public.consume_reminder_tick(p_ticket uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.reminder_ticks set consumed_at=clock_timestamp()
    where ticket=p_ticket and consumed_at is null and issued_at>clock_timestamp()-interval '90 seconds';
  return found;
end $$;
revoke all on function public.consume_reminder_tick(uuid) from public,anon,authenticated;
grant execute on function public.consume_reminder_tick(uuid) to service_role;

create function public.queue_reminder_push() returns void
language plpgsql security definer set search_path='' as $$
declare v_ticket uuid; v_request bigint;
begin
  delete from public.reminder_ticks where issued_at<now()-interval '1 day';
  if not exists (
    select from public.reminder_preferences p
    where p.push_enabled and public.is_active_user(p.owner_id)
      and exists(select from public.push_devices d where d.active and d.user_id=p.owner_id)
      and (exists(select from public.team_reminder_settings s
                  where s.owner_id=p.owner_id and s.minutes>0 and s.next_at<=now())
        or exists(select from public.admin_notices n
          join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
          where n.target_user=p.owner_id and n.private_notice and n.href='/agenda'
            and n.created_by=n.target_user and r.read_at is null and n.cancela_em>now()
            and n.created_at>=greatest(now()-interval '5 minutes',p.enabled_at)
            and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)))
  ) then return; end if;
  insert into public.reminder_ticks default values returning ticket into v_ticket;
  select net.http_post(
    url:='https://zebkdaihkkcjikndaduo.supabase.co/functions/v1/reminder-push',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('ticket',v_ticket),timeout_milliseconds:=45000
  ) into v_request;
  update public.reminder_ticks set request_id=v_request where ticket=v_ticket;
end $$;
revoke all on function public.queue_reminder_push() from public,anon,authenticated,service_role;
select cron.schedule('carblock_push_minuto','* * * * *','select public.queue_reminder_push()');
