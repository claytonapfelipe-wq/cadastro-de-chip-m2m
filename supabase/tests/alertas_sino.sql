begin;
-- Só roda dentro da transação. Os dois transportes são simulados.
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language sql as $$select '{"state":"accepted"}'::jsonb$$;
create or replace function cb_msg.email(q cb_msg.queue) returns text language sql as $$select 'aceito'$$;
create or replace function cb_msg.ready(t timestamptz) returns boolean language sql as $$select true$$;
do $$declare u uuid;begin
 assert not has_function_privilege('authenticated','public.msg_bell(uuid,jsonb)','execute');
 assert not has_function_privilege('authenticated','cb_msg.alerts_feed(uuid)','execute');
 for u in select id from public.profiles where active loop
 assert cb_msg.bell_items(u,array['conferencia','reativacao','estoque','ativacao','aviso','tarefa']) is not null;
 end loop;
end $$;
create or replace function cb_msg.bell_items(staff_id uuid,types text[]) returns jsonb language sql as $$
select case when 'conferencia'=any(types) then current_setting('test.sino')::jsonb else '{}'::jsonb end$$;
do $$
declare u uuid; j jsonb; q cb_msg.queue;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) and email like '%@%.%' and id not in(select staff from cb_msg.bell) limit 1;
 j:=jsonb_build_object('op','save','staff',u,'phone','5541999999999','revision',0,'categories',array['conferencia'],'consent',true);
 perform set_config('test.sino','{"antigo":{"kind":"conferencia","subject":"Antes","body":"Anterior"}}',true);
 perform public.msg_bell(u,j);
 perform cb_msg.bell_sync();
 assert not exists(select from cb_msg.queue where recipient=u and bell_key='antigo');
 perform set_config('test.sino','{"novo":{"kind":"conferencia","subject":"Verificar","body":"Novo aviso"}}',true);
 perform cb_msg.bell_sync();perform cb_msg.bell_sync();
 select * into strict q from cb_msg.queue where recipient=u and bell_key='novo';
 assert q.body='Novo aviso' and q.phone='5541999999999';
 perform cb_msg.finish(q);
 assert exists(select from cb_msg.queue where id=q.id and state='sent');
 perform set_config('test.sino','{"resolvido":{"kind":"conferencia","subject":"Checar","body":"Segundo aviso"}}',true);
 perform cb_msg.bell_sync();
 select * into strict q from cb_msg.queue where recipient=u and bell_key='resolvido';
 perform set_config('test.sino','{}',true);
 perform cb_msg.finish(q);
 assert exists(select from cb_msg.queue where id=q.id and state='cancelled');
 perform public.msg_bell(u,j||'{"categories":[],"revision":1}');
 assert not exists(select from cb_msg.bell where staff=u and cardinality(categories)>0);
end $$;
select 'ok';
rollback;
