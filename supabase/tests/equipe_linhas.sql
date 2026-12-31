begin;
create temp table simulated as select * from public.chips where status='ativo' limit 1;
create trigger team after update on simulated for each row execute function cb_msg.team_line_change();
do $$
declare u uuid; n int; chip uuid; a record;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 select id into strict chip from simulated;
 for a in select p.id,row_number() over() i from public.profiles p where p.active and email like '%@%.%' loop
 perform public.msg_bell(u,jsonb_build_object('op','save','staff',a.id,'phone','554199999999'||a.i,'categories',array['linhas'],'revision',coalesce((select revision from cb_msg.bell where staff=a.id),0),'consent',true));
 end loop;
 select count(*) into n from cb_msg.bell where 'linhas'=any(categories);
 assert n>1;
 update simulated set status='em_cancelamento',cancellation_sent_at=now();
 update simulated set status=status;
 assert (select count(*) from cb_msg.queue where team_chip=chip and state='pending')=2*n;
 assert (select count(*) from cb_msg.queue where team_chip=chip and due=public.business_deadline(now(),72))=n;
 update simulated set cancellation_sent_at=now()+interval '1 day';
 assert (select count(*) from cb_msg.queue where team_chip=chip and state='pending')=2*n;
 update simulated set status='cancelado';
 assert (select count(*) from cb_msg.queue where team_chip=chip and state='pending')=n;
 update simulated set status='reativacao_solicitada',reactivation_requested_at=now();
 assert (select count(*) from cb_msg.queue where team_chip=chip and due=public.reactivation_deadline(now()))=n;
 update simulated set status='ativo';
 assert (select count(*) from cb_msg.queue where team_chip=chip and state='pending')=2*n;
 assert (select count(distinct recipient) from cb_msg.queue where team_chip=chip and state='pending')=n;
 assert (select count(distinct body) from cb_msg.queue where team_chip=chip and state='pending')=2;
end $$;
rollback;
