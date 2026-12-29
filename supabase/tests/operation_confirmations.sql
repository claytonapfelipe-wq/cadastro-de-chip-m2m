begin;
do $$
declare u uuid; cust uuid; t uuid; c public.chips; rev int;
begin
 select id into strict u from public.profiles where public.is_active_user(id) limit 1;
 select id into strict cust from public.customers where active limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.headers','{}',true);
 t:=(public.manage_airtags(jsonb_build_object('op','create','name','Teste interno','serial',gen_random_uuid(),'plan_months',1))->>'id')::uuid;
 select revision into strict rev from public.airtags where id=t;
 perform public.manage_airtags(jsonb_build_object('op','link','id',t,'revision',rev,'customer_id',cust,'plan_cents',990,'plan_due',current_date,'plan_months',1));
 if not exists(select from public.customer_history where customer_id=cust and actor_id=u and after_data->>'id'=t::text) then raise exception 'histórico ausente'; end if;
 begin
 perform public.manage_airtags(jsonb_build_object('op','inativa','id',t,'revision',rev+1));
 raise exception 'desvínculo sem PIN';
 exception when insufficient_privilege then null; end;
 select * into strict c from public.chips where status='ativo' and client_id is null and reseller_id is null and imei is not null limit 1;
 perform public.assign_chip(c.id,c.revision,null,cust,'TESTE','AAA0000',true,c.imei,3500);
 begin
 perform public.assign_chip(c.id,c.revision+1,cust,null,null,null,true,null,null);
 raise exception 'linha sem PIN';
 exception when insufficient_privilege then null; end;
 if has_table_privilege('authenticated','public.audit_log','delete') or has_table_privilege('authenticated','public.audit_log','update') then raise exception 'permissões';end if;
end $$;
rollback;
