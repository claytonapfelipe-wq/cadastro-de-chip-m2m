-- Teste transacional com os dois transportes substituídos.
begin;
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language sql as $$select jsonb_build_object('state',coalesce(current_setting('sim.wa',true),'accepted'))$$;
create or replace function cb_msg.email(q cb_msg.queue) returns text language sql as $$select coalesce(current_setting('sim.mail',true),'aceito')$$;
do $$
declare u uuid; c cb_msg.people; m cb_msg.models; j jsonb; q cb_msg.queue;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 assert not has_function_privilege('authenticated','public.msg_admin(uuid,jsonb)','execute');
 select * into strict m from cb_msg.models where kind='cliente' and active limit 1;
 select * into strict c from cb_msg.people where kind=m.kind and phone ~ '^55[0-9]{10,11}$' and email like '%@%.%' limit 1;
 perform public.msg_admin(u,'{"op":"settings","enabled":true,"start":"09:00","end":"18:00","gap":5,"days":[1,3]}');
 assert cb_msg.allowed('2027-01-04 09:00-03');
 assert not cb_msg.allowed('2027-01-04 18:00-03');
 assert not cb_msg.allowed('2027-01-05 10:00-03');
 j:=jsonb_build_object('op','add','recipient',c.id,'model',m.id,'revision',m.revision,'email',c.email,'phone',c.phone,'subject',m.subject,'body',cb_msg.render(m.body,c.vars),'consent',true);
 begin
 perform public.msg_admin(u,j||'{"email":"fake@example.com"}');
 raise exception 'Contato alterado aceito';
 exception when invalid_parameter_value then null;end;
 perform public.msg_admin(u,j);
 select * into strict q from cb_msg.queue where model=m.id and recipient=c.id and created=now();
 perform public.msg_admin(u,to_jsonb(m)||'{"op":"save","active":false}');
 assert (select state='cancelled' from cb_msg.queue where id=q.id);
 perform public.msg_admin(u,to_jsonb(m)||jsonb_build_object('op','save','revision',m.revision+1));
 perform public.msg_admin(u,j||jsonb_build_object('revision',m.revision+2));
 select * into strict q from cb_msg.queue where model=m.id and recipient=c.id and created=now() and state='pending';
end $$;
create or replace function cb_msg.ready(t timestamptz) returns boolean language sql as $$ select true $$;
do $$
declare q cb_msg.queue;
begin
 select * into strict q from cb_msg.queue where created=now() and state='pending';
 update cb_msg.settings set end_at='18:00';

 perform cb_msg.finish(q);
 assert (select state='sent' from cb_msg.queue where id=q.id);
 perform set_config('sim.mail','erro HTTP 500',true);
 perform cb_msg.finish(q);
 assert (select state='failed' and wa='accepted' from cb_msg.queue where id=q.id);
 perform set_config('sim.mail','aceito',true);
 perform set_config('sim.wa','unknown',true);
 perform cb_msg.finish(q);
 assert (select state='unknown' and mail='aceito' from cb_msg.queue where id=q.id);
end $$;
do $$
declare u uuid; m cb_msg.models; x jsonb;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 select * into strict m from cb_msg.models where kind='equipe' limit 1;
 perform public.msg_admin(u,to_jsonb(m)||'{"op":"save","active":true}');
 x:=jsonb_build_object('op','alert','enabled',true,'model',m.id,'recipient',u,'phone','5511999999999');
 perform public.msg_admin(u,x);
 perform cb_msg.daily();
 perform cb_msg.daily();
 assert (select count(*) from cb_msg.queue where model=m.id and recipient=u and auto_day is not null)<=1;
 perform public.msg_admin(u,x||'{"enabled":false}');
 assert not exists(select from cb_msg.alerts where staff=u and model=m.id);
 assert not exists(select from cb_msg.queue where state='pending' and recipient=u and model=m.id);
end $$;
select 'ok' as result;
rollback;
