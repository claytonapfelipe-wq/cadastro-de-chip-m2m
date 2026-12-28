-- Run only in a transaction ending in rollback.
begin;
do $$
declare
 u uuid:=(select id from public.profiles where public.is_active_user(id) limit 1);
 s uuid:=gen_random_uuid();
 token uuid:=gen_random_uuid();
 clients uuid[]:=array(select id from public.customers where active limit 2);
 cmd jsonb:=jsonb_build_object('op','create','name','Teste','serial',gen_random_uuid(),'plan_months',3);
 tid uuid;
 action text;
 rev int;
begin
 assert clients[2] is not null;
 insert into auth.sessions(id,user_id) values(s,u);
 insert into carblock_security.pins(uid) values(u) on conflict do nothing;
 insert into carblock_security.sessions(sid,uid) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',s)::text,true);
 perform set_config('request.headers',jsonb_build_object('x-pin-proof',token)::text,true);
 begin
 perform public.manage_airtags(cmd);
 raise exception 'PIN ausente aceito';
 exception when insufficient_privilege then null; end;
 update carblock_security.sessions set proof=token,expires=now()+interval '1 minute' where sid=s;
 tid:=(public.manage_airtags(cmd)->>'id')::uuid;
 update carblock_security.sessions set proof=token,expires=now()+interval '1 minute' where sid=s;
 begin
 perform public.manage_airtags(cmd);
 raise exception 'duplicata aceita';
 exception when unique_violation then null; end;
 cmd:=cmd||jsonb_build_object('id',tid,'revision',2,'op','link','customer_id',clients[1],'plan_due',current_date);
 begin
 perform public.manage_airtags(cmd);
 raise exception 'sem valor';
 exception when check_violation then null; end;
 foreach action in array array['link','transfer','cancelada','link','inativa','descartada'] loop
 update carblock_security.sessions set proof=token,expires=now()+interval '1 minute' where sid=s;
 select revision into rev from public.airtags where id=tid;
 perform public.manage_airtags(cmd||jsonb_build_object('op',action,'revision',rev,'customer_id',case when action='transfer' then clients[2] else clients[1] end,'keep',true,'plan_cents',case when action='transfer' then 123 else 9900 end));
 if action='transfer' then
 assert exists(select from public.airtags where id=tid and customer_id=clients[2] and plan_cents=9900);
 elsif action in ('cancelada','inativa','descartada') then
 assert exists(select from public.airtags where id=tid and customer_id is null and status=action);
 end if;
 end loop;
 assert (select count(*) from public.audit_log where entity_id=tid)=7;
end$$;
select 'airtags_ok' as result;
rollback;
