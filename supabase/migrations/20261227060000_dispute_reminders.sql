-- Uma ocorrência por prazo, etapa e administrador. Uma atualização da nota
-- não inicia outro ciclo de avisos.
create table public.dispute_notice_receipts (
  dispute_id uuid not null,
  due date not null,
  phase text not null check (phase in ('soon','today','late')),
  recipient uuid not null,
  created_at timestamptz not null default now(),
  primary key(dispute_id,due,phase,recipient)
);
alter table public.dispute_notice_receipts enable row level security;
revoke all on public.dispute_notice_receipts from public, anon, authenticated;

create function public.dispatch_dispute_reminders() returns integer
language plpgsql security definer set search_path='' as $$
declare
  d date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  msg text;
  notice uuid;
  sent integer := 0;
begin
  if not public.notification_open() then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('carblock:dispute-reminders',0)) then return 0; end if;
  for r in
    with latest as (
      select distinct on (entity_id) entity_id, after_data
      from public.audit_log where entity_type='contestacao_fatura' and entity_id is not null
      order by entity_id, id desc
    ), pending as (
      select entity_id, (after_data->>'due')::date as due
      from latest where after_data->>'closed'='false'
    ), claimed as (
      insert into public.dispute_notice_receipts(dispute_id,due,phase,recipient)
      select t.entity_id,t.due,case when t.due<d then 'late' when t.due=d then 'today' else 'soon' end,p.id
      from pending t cross join public.profiles p
      where t.due<=d+3 and p.active and public.is_active_admin(p.id)
      on conflict do nothing returning recipient,phase
    )
    select recipient,count(*) filter(where phase='late') as late_count,
      count(*) filter(where phase='today') as today_count,
      count(*) filter(where phase='soon') as soon_count
    from claimed group by recipient
  loop
    msg:=format('Novos avisos de prazo · Em atraso %s · Hoje %s · Próximos 3 dias %s. Confira a agenda.',
      r.late_count,r.today_count,r.soon_count);
    insert into public.admin_notices(title,body,scope,target_user,channels,created_by,href,cancela_em,private_notice)
      values ('Prazos de contestações',msg,'um',r.recipient,array['web'],r.recipient,'/agenda',now()+interval '1 day',true)
      returning id into notice;
    insert into public.admin_notice_reads(notice_id,user_id) values(notice,r.recipient);
    insert into public.realtime_pings(kind,target_user,title,body,href)
      values('lembrete',r.recipient,'Prazos de contestações',msg,'/agenda');
    sent:=sent+1;
  end loop;
  return sent;
end $$;
revoke all on function public.dispatch_dispute_reminders() from public,anon,authenticated,service_role;
select cron.schedule('carblock_dispute_reminders','*/15 * * * *','select public.dispatch_dispute_reminders()');
