-- Only run in a transaction that ends in rollback.
begin;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
do $$
declare
 a uuid;
 b public.resellers;
 c public.chips;
begin
 select * into strict c from public.chips where reseller_id is not null and status='ativo' limit 1;
 a:=c.reseller_id;
 select * into strict b from public.resellers where active and id<>a limit 1;
 begin
   perform public.transfer_reseller_chip(c.id,c.revision,a,b.id,b.chip_unit_cents+1);
   raise exception 'preço divergente aceito';
 exception when invalid_parameter_value then null;
 end;
 perform public.transfer_reseller_chip(c.id,c.revision,a,b.id,b.chip_unit_cents);
 if not exists(select from public.chips where id=c.id and reseller_id=b.id and status='ativo'
  and activation_date is not distinct from c.activation_date and cost_cents is not distinct from c.cost_cents
  and revision>c.revision) or not exists(select from public.chip_history where chip_id=c.id
  and action='chip_transferido' and after_data->>'reseller_id'=b.id::text) then raise exception 'transferência'; end if;
 begin
   perform public.transfer_reseller_chip(c.id,c.revision,a,b.id,b.chip_unit_cents);
   raise exception 'transferência repetida';
 exception when serialization_failure then null;
 end;
 select * into c from public.chips where reseller_id is not null and status in ('em_cancelamento','reativacao_solicitada') limit 1;
 if found then
   begin
     perform public.set_reseller_chips(c.reseller_id,array[c.id],false);
     raise exception 'desvínculo pendente';
   exception when invalid_parameter_value then null;
   end;
 end if;
end $$;
select 'transfer_ok' result;
rollback;
