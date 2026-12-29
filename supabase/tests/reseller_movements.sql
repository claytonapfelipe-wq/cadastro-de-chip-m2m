-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
do $$
declare
 r uuid;
 n int;
 info jsonb;
begin
 select id into strict r from public.resellers where active and not exists
 (select from public.reseller_vehicle_counts where reseller_id=resellers.id and competence>='2030-12')
 order by base_vehicles desc limit 1;
 n:=public.reseller_current_vehicles(r,'2030-12');
 perform public.confirm_reseller_movement(r,'2030-12','entrada',4,null,null,n);
 begin
  perform public.confirm_reseller_movement(r,'2030-12','entrada',4,null,null,n);
  raise exception 'saldo obsoleto';
 exception when serialization_failure then null;
 end;
 perform public.confirm_reseller_movement(r,'2031-01','saida',n+4,null,null,n+4);
 begin
  perform public.confirm_reseller_movement(r,'2030-12','saida',1,null,null,n+4);
  raise exception 'saldo futuro negativo';
 exception when invalid_parameter_value then null;
 end;
 perform public.confirm_reseller_movement(r,'2030-12','entrada',2,null,null,n+4);
 if not exists(select from public.reseller_vehicle_counts where reseller_id=r and competence='2031-01' and vehicles=2)
 then raise exception 'contagem futura'; end if;
 perform public.close_reseller_count_and_register_invoice(r,'2031-01');
 info:=public.reseller_detail(r,'2031-02');
 if info->>'previous_invoiced' is distinct from '2' then raise exception 'comparação'; end if;
 begin
  perform public.add_reseller_movement(r,'2030-12','entrada',1);
  raise exception 'mês anterior ao fechamento';
 exception when invalid_parameter_value then null;
 end;
end $$;
select 'movements_ok' result;
rollback;
