begin;
create temp table simulated as select * from public.chips where false;
create trigger monthly_capture after insert or update on simulated for each row execute function cb_msg.monthly_capture();
create temp table reseller_vehicle_movements as select * from public.reseller_vehicle_movements where false;
create trigger monthly_capture after insert on reseller_vehicle_movements for each row execute function cb_msg.monthly_capture();
do $$
declare u uuid; admin_id uuid; x record; total bigint;
begin
 select id into strict admin_id from public.profiles where public.is_active_admin(id) limit 1;
 select id into strict u from public.profiles where active and id<>admin_id and email like '%@%.%' limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.msg_bell(admin_id,jsonb_build_object('op','save','staff',u,'phone','5541999999999','categories',array['mensalidade','aviso'],'revision',coalesce((select revision from cb_msg.bell where staff=u),0),'consent',true));
 insert into simulated select c.* from public.chips c join public.customers cu on c.client_id=cu.id where cu.active and c.status='ativo' and c.disposed_at is null limit 1;
 insert into simulated select c.* from public.chips c join public.resellers r on c.reseller_id=r.id where r.active and c.status='ativo' and c.disposed_at is null limit 1;
 insert into reseller_vehicle_movements select e.* from public.reseller_vehicle_movements e join public.resellers r on r.id=e.reseller_id where r.active and e.kind='entrada' limit 1;
 update simulated set notes='teste';
 assert (select count(*) from cb_msg.monthly_checks)=3;
 perform cb_msg.monthly_run();
 assert not exists(select from cb_msg.monthly_checks where result is not null);
 update cb_msg.monthly_checks set due=now();
 perform cb_msg.monthly_run();
 for x in select j.*,m.line_event,n.body,n.target_user,n.channels from cb_msg.monthly_checks j join cb_msg.models m on j.model=m.id left join public.admin_notices n on n.id=j.notice loop
 if x.notice is null then raise exception 'Falha % %',x.line_event,x.result;end if;
 assert x.target_user=x.staff and 'push'=any(x.channels) and 'web'=any(x.channels);
 assert (select count(*) from public.admin_notice_reads where notice_id=x.notice)=1;
 if x.staff=u then
 assert exists(select from cb_msg.queue where id=x.message and recipient=u and body=x.body);
 assert not (cb_msg.bell_items(u,array['aviso']) ? ('aviso/'||x.notice));
 end if;
 if x.line_event='monthly_client' then
 total:=(public.customer_summaries(array[x.owner_id])->x.owner_id::text->>'monthly')::bigint;
 assert strpos(x.body,cb_msg.monthly_money(total))>0;
 end if;
 end loop;
 perform cb_msg.monthly_run();
 assert (select count(*) from cb_msg.monthly_checks where notice is not null)=3;
 update simulated set client_id=null where client_id is not null;
 update simulated s set client_id=c.client_id from public.chips c where c.id=s.id and c.client_id is not null;
 assert (select count(*) from cb_msg.monthly_checks where result is null)=1;
 update simulated set client_id=null where client_id is not null;
 assert not exists(select from cb_msg.monthly_checks where result is null);
 update cb_msg.models set active=false where line_event='monthly_client';
 update simulated s set client_id=c.client_id from public.chips c where c.id=s.id and c.client_id is not null;
 assert not exists(select from cb_msg.monthly_checks where result is null);
end $$;
rollback;
