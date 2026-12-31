begin;
-- Nenhum envio externo durante os testes.
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language plpgsql as $$
begin
 assert dest='5541999999999' and body='😊 teste';
 return '{"state":"accepted"}';
end $$;
do $$
declare u uuid; m cb_msg.models; j jsonb; r jsonb; ids jsonb; cid uuid:=gen_random_uuid(); n int;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 assert strpos(pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure),'last_sample=clock_timestamp() where singleton is true;')>0;
 assert not has_function_privilege('authenticated','public.msg_campaign(uuid,jsonb)','execute');
 begin
 perform public.msg_campaign(null,'{"op":"list"}');
 raise exception 'admin';
 exception when insufficient_privilege then null; end;
 select * into strict m from cb_msg.models where kind='cliente' and active limit 1;
 select jsonb_agg(id) into ids from (select distinct on(phone) id from cb_msg.people where kind='cliente' and phone~'^55[1-9][0-9]{9,10}$' and email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' limit 500) x;
 n:=jsonb_array_length(ids);
 assert n>1;
 j:=jsonb_build_object('op','preview','ids',ids,'model',m.id,'revision',m.revision,'body','😊 Olá {{cliente_nome}}','subject','Aviso');
 begin
 perform public.msg_campaign(u,j||jsonb_build_object('ids',ids||jsonb_build_array(ids->0)));
 raise exception 'duplicate';exception when invalid_parameter_value then null;end;
 assert public.msg_campaign(u,j||'{"body":"{{variavel_inexistente}}"}')#>>'{rows,0,reason}' is not null;
 r:=public.msg_campaign(u,j);
 assert jsonb_array_length(r->'rows')=n;
 assert r#>>'{rows,0,body}'='😊 Olá '||(r#>>'{rows,0,name}');
 j:=j||jsonb_build_object('op','schedule','id',cid,'title','Teste','consent',true,'snapshot',r->>'snapshot');
 begin
 perform public.msg_campaign(u,j||'{"body":"alterado"}');
 raise exception 'stale';exception when invalid_parameter_value then null;end;
 begin
 perform public.msg_campaign(u,j-'consent');
 raise exception 'consent';exception when invalid_parameter_value then null;end;
 assert (public.msg_campaign(u,j)->>'count')::int=n;
 assert (public.msg_campaign(u,'{"op":"list"}')#>>'{0,pending}')::int=n;
 assert (select count(*) from cb_msg.queue where campaign=cid and state='pending' and email is not null)=n;
 assert (public.msg_campaign(u,jsonb_build_object('op','cancel','id',cid))->>'count')::int=n;
 j:='{"request":"8c83cfa4-b039-416f-becb-cd9b1e7f2b12","op":"sample","body":"😊 teste","phone":"5541999999999","consent":true}';
 begin
 perform public.msg_campaign(u,j||'{"phone":"123"}');
 raise exception 'phone';exception when invalid_parameter_value then null;end;
 assert public.msg_campaign(u,j)->>'state'='accepted';
 assert (select last_sample>=now() from cb_msg.settings where singleton);
 assert public.msg_campaign(u,j)->>'state'='duplicate';
end $$;
select 'ok';
rollback;
