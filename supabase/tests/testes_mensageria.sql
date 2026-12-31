begin;
-- Força a janela fechada. Nenhuma chamada externa.
create or replace function public.notification_open(at_time timestamptz default clock_timestamp()) returns boolean language sql as $$select false$$;
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language plpgsql as $$
begin
 assert op='send' and dest in ('5511999999999','5541998072837','5511974467707') and body='Teste 😊';
 return '{"state":"accepted"}';
end $$;
create or replace function cb_msg.send_email(q cb_msg.queue,manual boolean) returns text language plpgsql as $$
begin
 assert manual and q.body='Teste 😊' and q.email='teste@example.com';
 return 'aceito';
end $$;
do $$
declare u uuid; j jsonb; r jsonb;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 assert not has_function_privilege('authenticated','cb_msg.send_email(cb_msg.queue,boolean)','execute');
 assert not cb_msg.allowed(now());
 assert public.wa_config_v2(u)->>'open'='true';
 assert cb_msg.mail_result(200,'{"enviado":true}')='aceito';
 assert cb_msg.mail_result(200,'{"enviado":false}')='recusado';
 assert cb_msg.mail_result(200,'{"ok":true}')='aceito';
 assert cb_msg.mail_result(200,'{}')='a conferir';
 assert cb_msg.mail_result(500,'')='erro HTTP 500';
 j:='{"request":"8c83cfa4-b039-416f-becb-cd9b1e7f2b12","op":"sample","phone":"5511999999999","email":"teste@example.com","body":"Teste 😊","consent":true}';
 r:=public.msg_campaign(u,j);
 assert r->>'state'='accepted' and r->>'mail'='aceito';
 assert public.msg_campaign(u,j)->>'state'='duplicate';
 assert cb_msg.phone_br('041 99807-2837')='5541998072837';
 assert cb_msg.phone_br('0 21 41 99807-2837')='5541998072837';
 assert cb_msg.phone_br('0055 41 99807-2837')='5541998072837';
 assert cb_msg.phone_br('1234')='';
 foreach j in array array[j||jsonb_build_object('request',gen_random_uuid(),'phone','(41) 99807-2837'),j||jsonb_build_object('request',gen_random_uuid(),'phone','+55 (11) 97446-7707')] loop
 r:=public.msg_campaign(u,j);
 assert r->>'state'='accepted' and r->>'mail'='aceito';
 end loop;
end $$;
select 'ok';
rollback;
