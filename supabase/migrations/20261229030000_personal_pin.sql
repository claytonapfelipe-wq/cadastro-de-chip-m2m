-- Private state. Only the application server can operate the PIN state machine.
create schema if not exists carblock_security;
revoke all on schema carblock_security from public, anon, authenticated;
create table carblock_security.pins (
  uid uuid primary key references auth.users(id) on delete cascade,
  fingerprint text unique,
  rescue text unique,
  recovering boolean not null default false,
  failures int not null default 0,
  locked_until timestamptz
);
create table carblock_security.sessions (
  sid uuid primary key references auth.sessions(id) on delete cascade,
  uid uuid not null references carblock_security.pins(uid) on delete cascade,
  proof uuid, expires timestamptz
);
create index pin_sessions_user on carblock_security.sessions(uid);
create table carblock_security.rollout (id boolean primary key check(id), enforce boolean not null);
insert into carblock_security.rollout values(true,false);

create function public.carblock_pin(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  op text := p->>'op';
  u uuid := (p->>'uid')::uuid;
  s uuid := (p->>'sid')::uuid;
  target uuid := (p->>'target')::uuid;
  r carblock_security.pins;
  admin_user boolean;
  ok boolean;
  issue boolean := false;
  candidate text := p->>'candidate';
  action text;
begin
  if op='recover' then
    select uid into u from carblock_security.pins where rescue=p->>'key' for update;
  end if;
  if u is null or not public.is_active_user(u) then return '{"status":"invalid"}'; end if;
  admin_user := public.is_active_admin(u);
  if op='recover' and not admin_user then return '{"status":"invalid"}'; end if;
  if op='start' then
    insert into carblock_security.pins(uid) values(u) on conflict do nothing;
  end if;
  select * into r from carblock_security.pins where uid=u for update;
  if not found then return '{"status":"invalid"}'; end if;
  if op='finish' and admin_user and r.recovering and r.rescue=p->>'key' and r.fingerprint=candidate then
    update carblock_security.pins set rescue=null,recovering=false where uid=u;
    return '{"status":"ok"}';
  end if;
  if r.recovering and op<>'recover' then return '{"status":"invalid"}'; end if;
  if op <> 'recover' and r.locked_until > now() then return '{"status":"locked"}'; end if;
  if op='start' then
    return jsonb_build_object('status',case when r.fingerprint is null then 'create' else 'enter' end);
  end if;
  if op <> 'recover' and not exists(select 1 from auth.sessions where id=s and user_id=u) then
    return '{"status":"invalid"}';
  end if;
  if op not in ('recover','create','enter') and not exists(
    select 1 from carblock_security.sessions where uid=u and sid=s
  ) then return '{"status":"invalid"}'; end if;
  if op='session' then return '{"status":"ok"}'; end if;
  if r.locked_until is not null then
    update carblock_security.pins set failures=0,locked_until=null where uid=u;
    r.failures:=0;
  end if;
  ok := case
    when op='recover' then true
    when op='create' then r.fingerprint is null
    else r.fingerprint is not null and r.fingerprint=p->>'current' end;
  if ok and op in ('create','change','recover') then
    if candidate is null or candidate !~ '^[0-9a-f]{64}$' or (candidate=r.fingerprint and op<>'recover') then
      ok:=false;
    else
      begin
        update carblock_security.pins set fingerprint=candidate where uid=u;
      exception when unique_violation then ok:=false;
      end;
    end if;
  end if;
  if not coalesce(ok,false) then
    update carblock_security.pins set failures=failures+1,
      locked_until=case when failures>=4 then now()+interval '15 minutes' end where uid=u;
    if r.failures>=4 then
      insert into public.audit_log(actor_id,action,target_user_id) values(u,'pin_bloqueado',u);
      return '{"status":"locked"}';
    end if;
    return '{"status":"invalid"}';
  end if;
  if op in ('create','enter') then
    insert into carblock_security.sessions(sid,uid) values(s,u) on conflict do nothing;
    -- End the compatibility window once the existing team has enrolled.
    -- New accounts must then verify a PIN even on direct API calls.
    update carblock_security.rollout set enforce=true where id and not enforce and not exists (
      select 1 from public.profiles p join public.user_roles ur on ur.user_id=p.id
      where p.active and not exists (
        select 1 from carblock_security.pins cp where cp.uid=p.id and cp.fingerprint is not null
      )
    );
    issue:=admin_user and r.rescue is null;
    action:=case when admin_user then 'login_administrador' else 'login' end;
  elsif op='approve' then
    update carblock_security.sessions set proof=(p->>'proof')::uuid,expires=now()+interval '1 minute' where uid=u and sid=s;
    action:='pin_confirmado';
  elsif op='change' then
    delete from carblock_security.sessions where uid=u and sid<>s;
    action:='pin_alterado';
  elsif op='reset' then
    if not admin_user or target=u or not exists(select 1 from public.user_roles where user_id=target and role='colaborador')
       or public.is_active_admin(target) then raise exception 'Reset negado'; end if;
    insert into carblock_security.pins(uid) values(target)
      on conflict(uid) do update set fingerprint=null,rescue=null,recovering=false,failures=0,locked_until=null;
    delete from carblock_security.sessions where uid=target;
    action:='pin_redefinido';
  elsif op='rotate' and admin_user then
    issue:=true;
    action:='pin_codigo_renovado';
  elsif op='recover' then
    delete from carblock_security.sessions where uid=u;
    update carblock_security.pins set recovering=true where uid=u;
    action:='pin_recuperado';
  else raise exception 'Operação inválida';
  end if;
  if issue and coalesce(p->>'rescue','') !~ '^[0-9a-f]{64}$' then raise exception 'Código inválido'; end if;
  update carblock_security.pins set failures=0,locked_until=null,
    rescue=case when issue then p->>'rescue' else rescue end where uid=u;
  insert into public.audit_log(actor_id,action,target_user_id) values(u,action,coalesce(target,u));
  return jsonb_build_object('status','ok','issue',issue,'uid',u);
end $$;
revoke all on function public.carblock_pin(jsonb) from public,anon,authenticated;
grant execute on function public.carblock_pin(jsonb) to service_role;

-- Protect direct PostgREST requests as well as the application's server functions.
create function public.carblock_pin_check() returns void
language plpgsql security definer set search_path='' as $$
declare
  u uuid := auth.uid();
  s uuid := (auth.jwt()->>'session_id')::uuid;
  path text := current_setting('request.path',true);
begin
  if auth.role() is distinct from 'authenticated' then return; end if;
  if not (select enforce from carblock_security.rollout where id)
    and not exists(select 1 from carblock_security.pins where uid=u) then return; end if;
  if not exists(select 1 from carblock_security.sessions a join carblock_security.pins b using(uid)
    where a.uid=u and a.sid=s and (b.locked_until is null or b.locked_until<=now())) then
    raise insufficient_privilege using message='Entre novamente e confirme o PIN.';
  end if;
  if path ~ '^/rpc/(approve_signup|reject_signup|admin_set_cpf|chip_action|discard_chip|revert_inactive_to_canceled|price_chips_bulk|price_raise_apply|cancel_chips_bulk|resend_cancellation|conference_check|cancel_customer_line|change_chip_holder|assign_chip|assign_service_plan|assign_with_installation|save_chip_with_holder|customer_active|deactivate_reviewed_customer)/?$' then
    update carblock_security.sessions set proof=null,expires=null
    where uid=u and sid=s and expires>now() and proof::text=current_setting('request.headers',true)::jsonb->>'x-pin-proof';
    if not found then raise insufficient_privilege using message='Confirme o PIN para esta operação.'; end if;
  end if;
end $$;
revoke all on function public.carblock_pin_check() from public;
grant execute on function public.carblock_pin_check() to authenticated,anon,service_role;
do $$begin
 if exists(select 1 from pg_roles where rolname='authenticator' and exists(
   select from unnest(rolconfig) x where x like 'pgrst.db_pre_request=%' and x<>'pgrst.db_pre_request=public.carblock_pin_check'
 )) then raise exception 'Já existe uma verificação PostgREST'; end if;
end $$;
alter role authenticator set pgrst.db_pre_request='public.carblock_pin_check';
notify pgrst,'reload config';
notify pgrst,'reload schema';
