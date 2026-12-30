begin;
do $$
declare c uuid; js jsonb; a uuid; due date:=current_date+365;
begin
 select id into strict a from profiles where public.is_active_admin(id) limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.company_finance('2027-01');
 perform public.list_customers('{"status":"carteira"}');
 select customer_id into strict c from airtags join chips on client_id=customer_id where chips.status='ativo' and airtags.status='ativa' limit 1;
 js:=public.customer_portfolio(c)->'items';
 select jsonb_agg(x||'{"gross":10500}'::jsonb) into js from jsonb_array_elements(js) x;
 perform public.update_customer_prices(c,js,3,due,500,true);
 if exists(select from jsonb_array_elements(public.customer_portfolio(c)->'items') x where (x->>'net')::int<>9975 or (x->>'gross')::int is distinct from 10500) then raise exception 'totals'; end if;
 begin
 perform public.update_customer_prices(c,js,3,due,500,true);
 raise exception 'stale';
 exception when serialization_failure then null;end;
 select id into strict c from customers cu where active and not exists(select from chips where client_id=cu.id) and not exists(select from airtags where customer_id=cu.id) limit 1;
 perform public.stop_customer(c,(select revision from customers where id=c),'{}','Teste reversível','Quitado');
 if not exists(select from customers where id=c and not active and stop_balance='Quitado') then raise exception 'stop'; end if;
 perform public.customer_active(c,(select revision from customers where id=c),true);
 if not exists(select from customers where id=c and active) then raise exception 'reactivate'; end if;
 if (select count(*) from customers) <> (select sum((public.list_customers(jsonb_build_object('status',s))->>'total')::int) from unnest(array['carteira','conferencia','inativos']) s) then raise exception 'abas'; end if;
end $$;
rollback;
