begin;
-- Exercita os lembretes sem depender do horário da execução. Tudo volta ao estado inicial.
create or replace function public.notification_open(at_time timestamptz default clock_timestamp()) returns boolean language sql as $$select true$$;
do $$
declare u uuid; admin1 uuid; rid uuid; cust uuid; m cb_msg.models; payload jsonb; prev jsonb; cid uuid:=gen_random_uuid(); nid uuid; job bigint; first_at timestamptz;
begin
 select id into strict admin1 from public.profiles where public.is_active_admin(id) limit 1;
 select id into strict u from public.profiles where active and id<>admin1 limit 1;
 select id into strict rid from public.resellers where active limit 1;
 update public.resellers set phone='41999999999',email='teste@example.com' where id=rid;
 select id into strict cust from cb_msg.people where kind='cliente' and exists(select from public.chips where client_id=people.id and status='ativo') and phone<>'5541999999999' and length(phone)>11 and email like '%@%.%' limit 1;
 insert into cb_msg.models(name,kind,active,subject,body) values(cid::text,'cliente',true,'Teste','Olá {{cliente_nome}}') returning * into m;
 payload:=jsonb_build_object('op','preview','ids',jsonb_build_array(rid,cust),'model',m.id,'revision',m.revision,'body',m.body,'subject',m.subject,'mixed',true);
 prev:=public.msg_campaign(admin1,payload);
 assert jsonb_array_length(prev->'rows')=2;
 assert not exists(select from jsonb_array_elements(prev->'rows') x where x->>'body' is distinct from 'Olá '||(x->>'name'));
 perform public.msg_campaign(admin1,payload||jsonb_build_object('op','schedule','id',cid,'title','Teste','consent',true,'snapshot',prev->>'snapshot','date','2099-01-01T12:00'));
 assert exists(select from cb_msg.queue where campaign=cid and recipient=rid and customer is null);
 assert exists(select from cb_msg.queue where campaign=cid and recipient=cust and customer=cust);
 insert into public.admin_notices(title,body,scope,target_user,channels,created_by,href,private_notice,notify_after)
 values('Conferir','Teste','um',u,array['web'],u,'/painel',true,now()-interval '25 hours') returning id into nid;
 insert into public.admin_notice_reads(notice_id,user_id,read_at) values(nid,u,now());
 insert into cb_msg.monthly_checks(staff,owner_id,chip,model,notice,result)
 select u,cust,id,(select id from cb_msg.models where line_event='monthly_client'),nid,'Painel' from public.chips where client_id=cust and status='ativo' limit 1 returning id into strict job;
 perform cb_msg.monthly_followup();
 assert (select reminder is not null from cb_msg.monthly_checks where id=job);
 perform cb_msg.monthly_followup();
 assert (select escalated_at is not null from cb_msg.monthly_checks where id=job);
 perform set_config('request.jwt.claim.sub',admin1::text,true);
 begin perform public.monthly_review(nid); raise exception 'Confirmação por terceiro';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.monthly_review(nid);
 select confirmed_at into strict first_at from cb_msg.monthly_checks where id=job and confirmed_by=u;
 perform public.monthly_review(nid);
 assert first_at=(select confirmed_at from cb_msg.monthly_checks where id=job);
end $$;
rollback;
