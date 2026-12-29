-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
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
 b:=public.reseller_monthly_report(r,m);
 if b->>'origem' is distinct from 'previa' then raise exception 'prévia'; end if;
 perform public.close_reseller_count_and_register_invoice(r,m);
 set constraints all immediate;
 b:=public.reseller_monthly_report(r,m);
 if b->>'origem' is distinct from 'fechado' or b->>'vencimento' is null then raise exception 'arquivo'; end if;
 perform public.set_reseller_chips(r,array[c],false);
 if public.reseller_monthly_report(r,m) is distinct from b then raise exception 'histórico alterado'; end if;
 if (public.reseller_month_review(r,m)->>'report') is distinct from b#>>'{ordem_servico,total_cents}' then raise exception 'conferência'; end if;
end $$;
select 'archive_ok' result;
rollback;
