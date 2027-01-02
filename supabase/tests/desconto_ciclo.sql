begin;
do $$
declare c uuid; item jsonb; payload jsonb;
begin
 perform set_config('request.jwt.claim.sub',(select id from public.profiles where public.is_active_admin(id) limit 1)::text,true);
 select client_id into strict c from public.chips where client_id is not null and reseller_id is null and status='ativo' and coalesce(plan_months,1)=1 and coalesce(plan_cents,sale_cents)>=3500 limit 1;
 select x into strict item from jsonb_array_elements(public.customer_portfolio(c)->'items') x where x->>'kind'='chip' and (x->>'net')::int>=3500 limit 1;
 begin
  perform public.update_customer_prices(c,jsonb_build_array(item||'{"gross":3300}'::jsonb),1,current_date+730,0,false);
  raise exception 'bruto abaixo do mínimo';
 exception when invalid_parameter_value then null;end;
 payload:=jsonb_build_array(item||'{"gross":3500}'::jsonb);
 perform public.update_customer_prices(c,payload,1,current_date+730,500,false);
 assert exists(select from public.chips where id=(item->>'id')::uuid and plan_cents=3000 and gross_cents=3500 and sale_cents=3000);
end $$;
rollback;
