-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
do $$
declare
 r uuid;
 item jsonb:='[{"key":"teste_os","label":"Teste OS","quantity":1,"unit_cents":12345,"kind":"servico"}]';
 amount int;
begin
 select id into strict r from public.resellers where active and not exists(select from public.reseller_charges where reseller_id=resellers.id and active) limit 1;
 amount:=(public.reseller_count_snapshot(r,'2030-01')->>'total_cents')::int;
 perform public.save_reseller_charges(r,item);
 if (public.reseller_month_review(r,'2030-01')->>'total')::int<>amount+12345 then raise exception 'contagem'; end if;
 perform public.close_reseller_count_and_register_invoice(r,'2030-01');
 perform public.save_reseller_charges(r,jsonb_set(item,'{0,quantity}','0'));
 begin
  perform public.create_reseller_installment_plan(r,'servico','Teste OS','','mensal',12345,2,'2030-01-01');
  raise exception 'repetiu mensalidade fechada';
 exception when invalid_parameter_value then null; end;
 perform public.create_reseller_installment_plan(r,'servico','Teste OS','','mensal',12345,2,'2030-02-01');
 begin
  perform public.record_reseller_manual_charge(r,'2030-02',' teste   os ',12345,'2030-02-01');
  raise exception 'repetiu carnê';
 exception when invalid_parameter_value then null; end;
 perform public.save_reseller_charges(r,item);
 begin
  perform public.close_reseller_count_and_register_invoice(r,'2030-02');
  raise exception 'fechamento duplicado';
 exception when invalid_parameter_value then null; end;
 perform public.create_reseller_installment_plan(r,'servico','Teste OS 234','','mensal',12345,2,'2030-02-01');
 if (public.reseller_monthly_report(r,'2030-01')#>>'{ordem_servico,total_cents}')::int<>amount+12345 then raise exception 'arquivo alterado'; end if;
end $$;
select 'services_ok' result;
rollback;
