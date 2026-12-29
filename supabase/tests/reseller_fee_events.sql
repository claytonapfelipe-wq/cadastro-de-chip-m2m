-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
create temp table transitions as select id,reseller_id,status,exit_kind,cancellation_fee_cents,reactivation_fee_cents from public.chips with no data;
create trigger fees after update on transitions for each row execute function public.record_reseller_fee();
do $$
declare
 d date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 m text:=to_char(d,'YYYY-MM');
 nxt text:=to_char(d+interval '1 month','YYYY-MM');
 r uuid;
 c uuid;
 base int;
 b jsonb;
begin
 select id into strict r from public.resellers where active and not exists
 (select from public.reseller_invoices where reseller_id=resellers.id and competence in (m,nxt))
 and not exists(select from public.reseller_vehicle_counts where reseller_id=resellers.id and competence in (m,nxt)) limit 1;
 select id into strict c from public.chips where status='aguardando_ativacao' and reseller_id is null and client_id is null and purchase_date<d limit 1;
 perform public.set_reseller_chips(r,array[c],true);
 if not exists(select from public.chips where id=c and activation_date=d and status='ativo')
 or exists(select from public.reseller_fee_events where chip_id=c) then raise exception 'primeiro vínculo'; end if;
 insert into transitions values(c,r,'ativo',null,1234,567);
 base:=(public.reseller_count_snapshot(r,m)->>'total_cents')::int;
 update transitions set status='em_cancelamento';
 update transitions set status='cancelado';
 update transitions set status='cancelado';
 b:=public.reseller_month_review(r,m);
 if (b->>'total')::int<>base+1234 or b->>'total'<>b->>'report' then raise exception 'cancelamento %',b; end if;
 perform public.close_reseller_count_and_register_invoice(r,m);
 update transitions set status='reativacao_solicitada';
 update transitions set status='ativo';
 if (public.close_reseller_count_and_register_invoice(r,m)->>'total_cents')::int<>base+1234 then raise exception 'fatura alterada'; end if;
 b:=public.reseller_month_review(r,nxt);
 if (b->>'reactivation')::int<>567 or b->>'total'<>b->>'report' then raise exception 'repasse %',b; end if;
 perform public.close_reseller_count_and_register_invoice(r,nxt);
 if not exists(select from public.reseller_invoices where reseller_id=r and competence=nxt and reactivation_cents=567 and total_cents=(b->>'total')::int) then raise exception 'reativação'; end if;
end $$;
rollback;
