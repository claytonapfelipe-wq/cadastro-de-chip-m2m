-- One-off repair. Set repair.iccid, repair.line, repair.email, repair.imei,
-- repair.plate and repair.date transaction-locally after owner confirmation.
do $$
declare
 c public.chips;
 linked date;
begin
 select t.* into strict c from public.chips t join public.customers k on k.id=t.client_id
 where t.iccid=current_setting('repair.iccid') and t.msisdn=current_setting('repair.line')
 and k.active and lower(k.email)=lower(current_setting('repair.email'))
 and t.imei=current_setting('repair.imei') and t.vehicle_plate=current_setting('repair.plate')
 and t.status='aguardando_ativacao' and t.activation_date is null and t.reseller_id is null
 and t.cancellation_sent_at is null and t.cancellation_effective_at is null
 and t.reactivation_requested_at is null and t.disposed_at is null
 and t.plan_customer=k.id and t.plan_cents>0 for update of t,k;
 select (created_at at time zone 'America/Sao_Paulo')::date into strict linked
 from public.chip_history where chip_id=c.id and action='chip_vinculado'
 and actor_id=c.updated_by and after_data->>'client_id'=c.client_id::text order by created_at desc limit 1;
 if linked is distinct from current_setting('repair.date')::date or not public.is_active_admin(c.updated_by)
 then raise exception 'Confirme o vínculo e o responsável'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c.updated_by)::text,true);
 perform public.chip_action(c.id,c.revision,'chip_ativado',linked);
 if not exists(select from public.chips where id=c.id and status='ativo' and activation_date=linked
 and client_id=c.client_id and plan_cents=c.plan_cents and plan_due=c.plan_due
 and cost_cents is not distinct from c.cost_cents and imei=c.imei and vehicle_plate=c.vehicle_plate)
 then raise exception 'Ativação não confirmada'; end if;
end $$;
