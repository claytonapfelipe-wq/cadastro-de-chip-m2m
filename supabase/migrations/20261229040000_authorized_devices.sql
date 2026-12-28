-- Keep the previous service-only implementation intact for a transactional rollback.
alter function public.carblock_pin(jsonb) set schema carblock_security;
alter function carblock_security.carblock_pin(jsonb) rename to pin_before_devices;
revoke all on function carblock_security.pin_before_devices(jsonb) from public,anon,authenticated,service_role;

create table carblock_security.devices (
 id uuid primary key default gen_random_uuid(),
 uid uuid not null references auth.users(id) on delete cascade,
 token_hash text not null check(token_hash ~ '^[0-9a-f]{64}$'),
 label text not null check(length(label) between 1 and 64),
 state text not null check(state in ('pending','allowed','blocked','removed')),
 meta jsonb not null,
 requested_at timestamptz not null default now(),
 last_login timestamptz,
 unique(uid,token_hash)
);
alter table carblock_security.sessions add column device_id uuid references carblock_security.devices,
 add column seen_at timestamptz not null default now();
create index device_session_idx on carblock_security.sessions(device_id);
create table carblock_security.access_events (
 id bigint generated always as identity primary key,
 uid uuid not null references auth.users(id) on delete cascade,
 happened_at timestamptz not null default now(),
 event text not null, label text, meta jsonb not null
);
create index access_time_idx on carblock_security.access_events(happened_at desc);
revoke all on all tables in schema carblock_security from public,anon,authenticated;
create function carblock_security.log_access(account uuid,kind text,device_label text,info jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into carblock_security.access_events(uid,event,label,meta)
 values(account,kind,device_label,coalesce(info,'{}'));
 delete from carblock_security.access_events where happened_at < now()-interval '90 days';
end $$;
revoke all on function carblock_security.log_access(uuid,text,text,jsonb) from public,anon,authenticated;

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
    return jsonb_build_object('known',exists(select 1 from carblock_security.devices where uid=u and token_hash=browser_key and state<>'removed'),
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
    -- The PIN has already been verified. No session is granted for an unknown browser.
    select * into d from carblock_security.devices where uid=u and token_hash=browser_key for update;
    if not found or d.state='removed' then
      bootstrap:=admin_user and r.rescue is null and not exists(
        select 1 from carblock_security.devices where uid=u);
      insert into carblock_security.devices(uid,token_hash,label,state,meta)
      values(u,browser_key,device_label,case when bootstrap then 'allowed' else 'pending' end,info)
      on conflict(uid,token_hash) do update set state='pending',label=excluded.label,meta=excluded.meta,
        requested_at=now(),last_login=null
      returning * into d;
      perform carblock_security.log_access(u,case when bootstrap then 'first_admin' else 'request' end,d.label,info);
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

-- Authenticated admin only. A server-issued, single-use proof is required for mutations.
create function public.carblock_devices(op text default 'list',target uuid default null, page_num integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 s uuid:=(auth.jwt()->>'session_id')::uuid;
 mine uuid;
 d carblock_security.devices;
 result jsonb;
begin
 select device_id into mine from carblock_security.sessions where sid=s and uid=u;
 if mine is null then raise insufficient_privilege; end if;
 if not public.is_active_admin(u) then
   if op='count' then return '{"pending":0}'; end if;
   raise insufficient_privilege;
 end if;
 if op='list' then
   select jsonb_build_object(
    'devices',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.id,'name',p.full_name,'label',b.label,'state',b.state,'meta',b.meta,
      'current',b.id=mine,'requested',b.requested_at,'login',b.last_login,
      'connected',exists(select 1 from carblock_security.sessions a where a.device_id=b.id and a.seen_at>now()-interval '2 minutes'),
      'sessions',(select count(*) from carblock_security.sessions a where a.device_id=b.id)
      ) order by (b.state='pending') desc,b.requested_at desc)
      from carblock_security.devices b join public.profiles p on p.id=b.uid where b.state<>'removed'),'[]'),
    'history',coalesce((select jsonb_agg(h) from (
      select e.id,e.happened_at,e.event,e.label,e.meta,p.full_name from carblock_security.access_events e
      join public.profiles p on e.uid=p.id where e.happened_at>=now()-interval '90 days'
      order by e.happened_at desc,e.id desc limit 25 offset least(greatest(page_num,0),100000)*25
    )h),'[]')) into result;
   return result;
 end if;
 if op='count' then
   return jsonb_build_object('pending',(select count(*) from carblock_security.devices where state='pending'));
 end if;
 if op is null or op not in ('allow','block','remove','disconnect') or target=mine then raise insufficient_privilege; end if;
 update carblock_security.sessions set proof=null,expires=null
 where uid=u and sid=s and expires>now() and proof::text=current_setting('request.headers',true)::jsonb->>'x-pin-proof';
 if not found then raise insufficient_privilege; end if;
 select * into strict d from carblock_security.devices where id=target and state<>'removed' for update;
 if op='allow' then
   if d.state not in ('pending','blocked') or not public.is_active_user(d.uid) then raise insufficient_privilege; end if;
   update carblock_security.devices set state='allowed' where id=d.id;
 else
   if op<>'disconnect' then
     update carblock_security.devices set state=case when op='block' then 'blocked' else 'removed' end where id=d.id;
   end if;
   delete from carblock_security.sessions where device_id=d.id;
 end if;
 insert into public.audit_log(actor_id,action,target_user_id,after_data)
 values(u,'device_'||op,d.uid,jsonb_build_object('device_id',d.id));
 perform carblock_security.log_access(d.uid,op,d.label,jsonb_build_object('admin',(select full_name from public.profiles where id=u)));
 return '{"ok":true}';
end $$;
revoke all on function public.carblock_devices(text,uuid,integer) from public,anon;
grant execute on function public.carblock_devices(text,uuid,integer) to authenticated;
notify pgrst,'reload schema';
