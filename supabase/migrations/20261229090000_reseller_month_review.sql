-- Read only. Compare the existing close and service-order rules without creating a count.
create function public.reseller_month_review(p_reseller uuid,p_competence text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 first_day date;
 next_month date;
 detail jsonb;
 bill public.reseller_invoices;
 saved public.reseller_vehicle_counts;
 fees bigint;
 movements jsonb;
 manual bigint;
 installments bigint;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_competence is null or p_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
   raise exception 'Competência inválida' using errcode='22023';
 end if;
 first_day:=(p_competence||'-01')::date;
 next_month:=(first_day+interval '1 month')::date;
 detail:=public.reseller_detail(p_reseller,p_competence);
 select * into bill from public.reseller_invoices where reseller_id=p_reseller and competence=p_competence;
 select * into saved from public.reseller_vehicle_counts where reseller_id=p_reseller and competence=p_competence;

 -- Match reseller_count_snapshot, including its existing timestamp boundaries.
 select coalesce(sum(cancellation_fee_cents),0) into fees from public.chips
 where reseller_id=p_reseller
 and (status in ('cancelado','em_cancelamento','reativacao_solicitada','descartado') or cancellation_sent_at is not null)
 and coalesce(cancellation_sent_at,cancellation_effective_at,updated_at)>=first_day
 and coalesce(cancellation_sent_at,cancellation_effective_at,updated_at)<next_month;

 -- Use the owner and fee at each transition. A later transfer must not move the event.
 with history as (
   select h.chip_id,h.after_data j,h.created_at,h.new_status::text as state,
     (h.created_at at time zone 'America/Sao_Paulo')::date as recorded
   from public.chip_history h
   where h.after_data->>'reseller_id'=p_reseller::text
   and h.previous_status is distinct from h.new_status
   and (h.new_status in ('em_cancelamento','cancelado','reativacao_solicitada') or
        (h.new_status='ativo' and h.previous_status in ('cancelado','reativacao_solicitada')))
 ), events as (
   select chip_id,j,state,case state
    when 'ativo' then coalesce((j->>'reactivation_date')::date,recorded)
    when 'cancelado' then coalesce(((j->>'cancellation_effective_at')::timestamptz at time zone 'America/Sao_Paulo')::date,recorded)
    else recorded end as day from history
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'line',coalesce(j->>'msisdn',j->>'iccid','—'),'day',day,'state',state,
   'fee',case state when 'ativo' then (j->>'reactivation_fee_cents')::int
      when 'cancelado' then (j->>'cancellation_fee_cents')::int end
 ) order by day,chip_id,state),'[]'::jsonb) into movements from events where day>=first_day and day<next_month;

 select coalesce(sum(total_cents),0) into manual from public.reseller_manual_charges
 where reseller_id=p_reseller and competence=p_competence and status::text<>'cancelada';
 select coalesce(sum(i.amount_cents),0) into installments from public.reseller_installments i
 join public.reseller_installment_plans p on p.id=i.plan_id
 where p.reseller_id=p_reseller and i.due_date>=first_day and i.due_date<next_month;

 return jsonb_build_object('events',movements,'manual',manual,'installments',installments,
   'pendingCancel',(detail#>>'{chips,em_cancelamento}')::int,
   'pendingResume',(select count(*) from public.chips where reseller_id=p_reseller and status='reativacao_solicitada'),
   'source',case when bill.id is not null then 'invoice' when saved.reseller_id is not null then 'count' else 'estimate' end,
   'cancellation',case when bill.id is not null then coalesce(bill.cancellation_cents,0)
      when saved.reseller_id is not null then coalesce((saved.breakdown->>'valor_cancelamentos_cents')::int,0) else fees end,
   'total',coalesce(bill.total_cents,saved.calculated_cents,(detail->>'total_cents')::bigint+fees),
   'report',(public.build_service_order(p_reseller,p_competence)->>'total_cents')::bigint);
end $$;
revoke all on function public.reseller_month_review(uuid,text) from public,anon;
grant execute on function public.reseller_month_review(uuid,text) to authenticated;
notify pgrst,'reload schema';
