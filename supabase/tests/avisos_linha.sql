begin;
create temp table test_chips as select * from public.chips where false;
create trigger fee after update on test_chips for each row execute function public.record_reseller_fee();
create trigger notice after update on test_chips for each row execute function cb_msg.line_transition();
do $$
declare u uuid; c public.chips; who uuid; k text; op text; amount int; payload jsonb; rid uuid; v jsonb;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 assert (select count(*) from cb_msg.models where line_event is not null)=16;
 assert exists(select from jsonb_array_elements(public.msg_admin(u,'{"op":"list"}')->'models') x where x->>'line_event' is not null);
 foreach amount in array array[0,1500,2000,1000] loop
 k:=case when amount in (0,1500) then 'revendedor' else 'cliente' end;
 op:=case when amount=1000 then 'reativação' else 'cancelamento' end;
 select * into strict c from public.chips where status::text=case when amount=1000 then 'cancelado' else 'ativo' end and client_id is null and reseller_id is null and disposed_at is null
 and id not in(select id from test_chips) and iccid in (select iccid from public.chips group by iccid having count(*)=1) limit 1;
 insert into test_chips select c.*;
 if k='revendedor' then
 select id into strict who from public.resellers where active limit 1;
 update public.resellers set phone='41999999999',email='teste@example.com' where id=who;
 else select id into strict who from cb_msg.people where kind=k and length(phone)>11 and email like '%@%.%' limit 1;end if;
 v:=public.msg_lines(u,jsonb_build_object('action','find','iccid',c.iccid));
 payload:=v||jsonb_build_object('action','register','iccid',c.iccid,'recipient',who,'kind',k,'fee',amount,'operation',op);
 begin
 perform public.msg_lines(u,payload||'{"fee":101}');
 raise exception 'taxa inválida aceita';
 exception when invalid_parameter_value then null;end;
 perform public.msg_lines(u,payload);
 select id into strict rid from cb_msg.line_requests where chip=c.id and not closed;
 if op='cancelamento' then
 update test_chips set status='em_cancelamento',cancellation_sent_at=now() where id=c.id;
 update test_chips set cancellation_sent_at=now()+interval '4 days' where id=c.id;
 update test_chips set status='cancelado',cancellation_fee_cents=1500,exit_kind='cancelamento' where id=c.id;
 if k='revendedor' then assert exists(select from public.reseller_fee_events where chip_id=c.id and cents=amount and reseller_id=who);end if;
 else
 update test_chips set status='reativacao_solicitada',reactivation_requested_at=now() where id=c.id;
 update test_chips set reactivation_requested_at=now()+interval '1 day' where id=c.id;
 update test_chips set status='ativo',reactivation_fee_cents=1000 where id=c.id;
 end if;
 assert (select count(*) from cb_msg.line_events e join cb_msg.queue q on q.id=e.message where e.request=rid and q.recipient=who and q.body like '%'||c.iccid||'%')=4;
 assert exists(select from cb_msg.line_events where request=rid and cost>0);
 end loop;
 assert jsonb_array_length(public.msg_lines(u,'{"action":"list"}')->'rows')>=4;
end $$;
rollback;
