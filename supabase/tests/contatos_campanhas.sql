begin;
do $$
declare c public.customers; rid uuid; u uuid; m cb_msg.models; r jsonb;
begin
 assert cb_msg.reseller_phone(null,'41 99999-0000')='5541999990000';
 assert cb_msg.reseller_phone('','Pessoa de contato')='';
 assert cb_msg.reseller_phone('11999990001','41999990000')='5511999990001';
 c.phone:='(41) 99999-0000'; c.whatsapp:='inválido';
 assert cb_msg.phone(c)='5541999990000';
 c.whatsapp:='11 99999-0001';
 assert cb_msg.phone(c)='5511999990001';
 select id into strict rid from public.resellers where active limit 1;
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 update public.resellers set phone=null,contact_name='41 99999-0000',email='teste@example.com' where id=rid;
 insert into cb_msg.models(name,kind,active,subject,body) values(gen_random_uuid()::text,'revendedor',true,'Teste','Olá {{revendedor_nome}}') returning * into m;
 r:=public.msg_campaign(u,jsonb_build_object('op','preview','model',m.id,'revision',m.revision,'ids',jsonb_build_array(rid),'subject',m.subject,'body',m.body));
 assert r#>>'{rows,0,phone}'='5541999990000';
 assert r#>>'{rows,0,email}'='teste@example.com';
 assert r#>>'{rows,0,body}'='Olá '||(r#>>'{rows,0,name}');
 assert r#>>'{rows,0,reason}' is null;
end $$;
rollback;
