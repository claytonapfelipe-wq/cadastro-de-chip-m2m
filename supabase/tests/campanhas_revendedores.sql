begin;
do $$
declare u uuid; m cb_msg.models; j jsonb; r jsonb; rid uuid; cid uuid:=gen_random_uuid();
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 select id into strict rid from public.resellers where active limit 1;
 update public.resellers set phone='41999999999',email='teste@example.com' where id=rid;
 insert into cb_msg.models(name,kind,active,subject,body) values(cid::text,'revendedor',true,'Teste','Olá {{revendedor_nome}}') returning * into m;
 j:=jsonb_build_object('op','preview','ids',jsonb_build_array(rid),'model',m.id,'revision',m.revision,'body',m.body,'subject',m.subject);
 begin
 perform public.msg_campaign(u,j||jsonb_build_object('ids',jsonb_build_array((select id from cb_msg.people where kind='cliente' limit 1))));
 raise exception 'Aceitou cliente em campanha de revenda';
 exception when invalid_parameter_value then null;end;
 r:=public.msg_campaign(u,j);
 assert r#>>'{rows,0,body}'='Olá '||(r#>>'{rows,0,name}');
 perform public.msg_campaign(u,j||jsonb_build_object('op','schedule','id',cid,'title','Teste','consent',true,'snapshot',r->>'snapshot','date','2099-01-01T12:00'));
 assert exists(select from cb_msg.queue where campaign=cid and recipient=rid and customer is null and phone='5541999999999' and email='teste@example.com');
end $$;
rollback;
