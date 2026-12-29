-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
do $$
declare
 m text:='2033-08';
 a jsonb;
 b jsonb;
 prices jsonb;
 invoice uuid;
 partner uuid;
begin
 select jsonb_object_agg(key,value->'forecast') into prices
 from jsonb_each(public.reseller_finance_projection(m)) where value->>'source'='estimate';
 if prices is null then raise exception 'Sem revendedores de teste'; end if;
 begin
   perform public.confirm_reseller_batch(m,'{}');
   raise exception 'Confirmação desatualizada aceita';
 exception when serialization_failure then null; end;
 a:=public.confirm_reseller_batch(m,prices);
 if (a->>'generated')::int<>(select count(*) from jsonb_each(prices)) then raise exception 'Lote incompleto'; end if;
 select id into strict invoice from public.reseller_invoices where competence=m limit 1;
 perform public.mark_reseller_invoice_paid(invoice);
 begin
   perform public.mark_reseller_invoice_paid(invoice);
   raise exception 'Baixa repetida';
 exception when invalid_parameter_value then null; end;
 b:=public.close_reseller_competence(m);
 if b->>'skipped_paid'<>'1' then raise exception 'Baixa não preservada'; end if;
 if (b->>'preserved')::int<>(a->>'generated')::int or b->>'generated'<>'0' or b->>'total_cents'<>'0' then
   raise exception 'Repetição contabilizada';
 end if;
 select id into strict partner from public.resellers where active limit 1;
 perform public.create_reseller_installment_plan(partner,'servico','Teste conferência','','mensal',999,2,'2033-09-25');
 perform public.save_reseller_charges(partner,'[{"key":"audit_test","label":"Teste conferência","quantity":1,"unit_cents":999,"kind":"servico"}]');
 b:=public.close_reseller_competence('2033-09');
 if jsonb_array_length(b->'pending')<>1 or b->>'skipped_paid'<>'0' then raise exception 'Falha confundida com pagamento'; end if;
end $$;
select 'batch_ok' result;
rollback;
