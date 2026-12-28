begin;
do $$
declare
 c public.chips;
 target uuid;
 checked int:=0;
begin
 select id into strict target from public.customers where active limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from public.profiles where public.is_active_admin(id) limit 1))::text,true);
 for c in select distinct on (supplier_id) * from public.chips where status='aguardando_ativacao'
  and client_id is null and reseller_id is null and cancellation_sent_at is null
  and cancellation_effective_at is null and disposed_at is null and reactivation_requested_at is null
  order by supplier_id,id limit 5 loop
  perform public.assign_chip(c.id,c.revision,null,target,null,null,true,null,3500);
  assert exists(select from public.chips where id=c.id and client_id=target and status='ativo'
    and activation_date=(statement_timestamp() at time zone 'America/Sao_Paulo')::date and cost_cents is not distinct from c.cost_cents);
  assert exists(select from public.chip_history where chip_id=c.id and previous_status='aguardando_ativacao' and new_status='ativo' and action='chip_vinculado');
  checked:=checked+1;
 end loop;
 assert checked>0;
end$$;
select 'activation_ok' result;
rollback;
