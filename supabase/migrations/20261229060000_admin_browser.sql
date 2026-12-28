create or replace function public.carblock_pin(p jsonb) returns jsonb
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
  browser_key text:=p->>'device';
  info jsonb:=coalesce(p->'meta','{}');
  device_label text:=coalesce(nullif(left(btrim(p->>'label'),64),''),'Navegador');
  d carblock_security.devices;
  bootstrap boolean;
begin
  if op='denied' then
    select id into u from public.profiles where username=p->>'identifier' or lower(email)=p->>'identifier' limit 1;
    if found then perform carblock_security.log_access(u,'password',null,info); end if;
    return '{"status":"ok"}';
  end if;
  if coalesce(browser_key,'') !~ '^[0-9a-f]{64}$' then return '{"status":"revoked"}'; end if;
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
    update carblock_security.devices set state='blocked' where uid=u and state in ('pending','allowed');
    insert into carblock_security.devices(uid,token_hash,label,state,meta)
      values(u,browser_key,'Recuperação administrativa','allowed',info)
      on conflict(uid,token_hash) do update set state='allowed',meta=excluded.meta,label=excluded.label;
    perform carblock_security.log_access(u,'recovery','Recuperação administrativa',info);
    update carblock_security.pins set rescue=null,recovering=false where uid=u;
    return '{"status":"ok"}';
  end if;
  if r.recovering and op<>'recover' then return '{"status":"invalid"}'; end if;
  if op <> 'recover' and r.locked_until > now() then return '{"status":"locked"}'; end if;
  if op='start' then
    return jsonb_build_object('known',exists(select 1 from carblock_security.devices where uid=u and token_hash=browser_key and state in ('allowed','blocked')),
      'autoAdmin',admin_user and r.fingerprint is not null,
      'bootstrap',admin_user and r.rescue is null and not exists(select 1 from carblock_security.devices where uid=u),
      'status',case when r.fingerprint is null then 'create' else 'enter' end);
  end if;
  if op <> 'recover' and not exists(select 1 from auth.sessions where id=s and user_id=u) then
    return '{"status":"invalid"}';
  end if;
  if op not in ('recover','create','enter') then
    if not exists(select 1 from carblock_security.sessions a join carblock_security.devices b on a.device_id=b.id
        where a.uid=u and a.sid=s and b.uid=u and b.token_hash=browser_key and b.state='allowed') then
      return '{"status":"revoked"}';
    end if;
    if op='session' then
      update carblock_security.sessions set seen_at=now() where sid=s and seen_at<now()-interval '30 seconds';
      return '{"status":"ok"}';
    end if;
  end if;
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
    perform carblock_security.log_access(u,'pin',null,info);
    update carblock_security.pins set failures=failures+1,
      locked_until=case when failures>=4 then now()+interval '15 minutes' end where uid=u;
    if r.failures>=4 then
      insert into public.audit_log(actor_id,action,target_user_id) values(u,'pin_bloqueado',u);
      return '{"status":"locked"}';
    end if;
    return '{"status":"invalid"}';
  end if;
  if op in ('create','enter') then
    -- Only an existing, verified administrator PIN can authorize another browser.
    select * into d from carblock_security.devices where uid=u and token_hash=browser_key for update;
    if not found or d.state='removed' or (d.state='pending' and admin_user and op='enter') then
      bootstrap:=admin_user and r.rescue is null and not exists(
        select 1 from carblock_security.devices where uid=u);
      insert into carblock_security.devices(uid,token_hash,label,state,meta)
      values(u,browser_key,device_label,case when bootstrap or (admin_user and op='enter') then 'allowed' else 'pending' end,info)
      on conflict(uid,token_hash) do update set state=excluded.state,label=excluded.label,meta=excluded.meta,
        requested_at=now(),last_login=null where devices.state in ('removed','pending')
      returning * into d;
      if not found then return '{"status":"blocked"}'; end if;
      perform carblock_security.log_access(u,case when bootstrap then 'first_admin'
        when d.state='allowed' then 'admin_browser' else 'request' end,d.label,info);
    end if;
    if d.state<>'allowed' then
      perform carblock_security.log_access(u,d.state,d.label,info);
      update carblock_security.pins set failures=0,locked_until=null where uid=u;
      return jsonb_build_object('status',d.state);
    end if;
    update carblock_security.devices set last_login=now(),meta=info where id=d.id;
    insert into carblock_security.sessions(sid,uid,device_id) values(s,u,d.id);
    perform carblock_security.log_access(u,'login',d.label,info);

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
    update carblock_security.devices set state='removed' where uid=target and state in ('pending','allowed');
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
