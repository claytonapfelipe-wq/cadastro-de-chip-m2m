create or replace function public.classify_free_batch(p_rows jsonb,p_kind text)
returns integer language plpgsql security definer set search_path='' as $$
declare r record; n integer:=0;
begin
 if auth.uid() is null or not public.is_active_admin(auth.uid()) then raise insufficient_privilege; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 15
 then raise invalid_parameter_value; end if;
 if (select count(distinct id) from jsonb_to_recordset(p_rows) x(id uuid))<>jsonb_array_length(p_rows)
 then raise invalid_parameter_value; end if;
 for r in select * from jsonb_to_recordset(p_rows) x(id uuid, revision integer) order by id loop
   perform public.classify_free_line(r.id,r.revision,p_kind);
   n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.classify_free_batch(jsonb,text) from public,anon;
grant execute on function public.classify_free_batch(jsonb,text) to authenticated;
-- Monthly forecast from today's portfolio, not a reconstruction of past positions.
create or replace function public.company_finance(p_month text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 first_day date;
 next_month date;
 result jsonb;
begin
 if auth.uid() is null or not public.is_active_admin(auth.uid()) then raise insufficient_privilege; end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise invalid_parameter_value; end if;
 first_day:=(p_month||'-01')::date;
 next_month:=(first_day+interval '1 month')::date;
 with lines as materialized (
   select c.*,cu.active as customer_active
   from public.chips c left join public.customers cu on cu.id=c.client_id
   where c.status='ativo'
 ), plans as (
   select false tag,client_id customer,plan_due due,plan_months months,
          case when plan_due is null or plan_months is null then sale_cents else plan_cents end amount
   from lines where customer_active and reseller_id is null
   union all
   select true,t.customer_id,t.plan_due,t.plan_months,t.plan_cents
   from public.airtags t join public.customers cu on cu.id=t.customer_id
   where t.status='ativa' and cu.active
 ), due_plans as (
   select *,case when due is null or months is null then true else due<next_month and
     mod((extract(year from first_day)-extract(year from due))*12+
       extract(month from first_day)-extract(month from due),months)=0 end payable from plans
 ), events as (
   select new_status state,
     case when new_status='cancelado' then (after_data->>'cancellation_fee_cents')::int
          else (after_data->>'reactivation_fee_cents')::int end fee,
     case when new_status='cancelado' then coalesce(
       ((after_data->>'cancellation_effective_at')::timestamptz at time zone 'America/Sao_Paulo')::date,
       (created_at at time zone 'America/Sao_Paulo')::date)
     else coalesce((after_data->>'reactivation_date')::date,(created_at at time zone 'America/Sao_Paulo')::date) end as event_date
   from public.chip_history
   where (new_status='cancelado' and previous_status is not null and previous_status not in ('cancelado','reativacao_solicitada')
          and coalesce(after_data->>'exit_kind','cancelamento')='cancelamento')
      or (new_status='ativo' and previous_status in ('cancelado','reativacao_solicitada'))
 ), fees as (select * from events where event_date>=first_day and event_date<next_month),
 receivables as (
   select 'issued' kind,total_cents amount,paid_cents paid from public.reseller_invoices
    where competence=p_month and status<>'cancelada'
   union all select 'manual',total_cents,paid_cents from public.reseller_manual_charges
    where competence=p_month and status<>'cancelada'
   union all select 'installments',amount_cents,paid_cents from public.reseller_installments
    where due_date>=first_day and due_date<next_month
 )
 select jsonb_build_object(
   'customers',(select count(distinct customer) from plans),
   'chips',(select count(*) from plans where not tag),
   'tags',(select count(*) from plans where tag),
   'chipRevenue',(select coalesce(sum(amount),0) from due_plans where payable and not tag),
   'tagRevenue',(select coalesce(sum(amount),0) from due_plans where payable and tag),
   'missingPrice',(select count(*) from plans where coalesce(amount,0)<=0),
   'trackers',count(distinct nullif(btrim(imei),'')),
   'active',count(*),'cost',coalesce(sum(cost_cents),0),
   'missingCost',count(*) filter(where coalesce(cost_cents,0)<=0),
   'free',count(*) filter(where client_id is null and reseller_id is null),
   'candidates',count(*) filter(where operational_review='avaliarCancelamento' and client_id is null and reseller_id is null),
   'savings',coalesce(sum(cost_cents) filter(where operational_review='avaliarCancelamento' and client_id is null and reseller_id is null and cost_cents>0),0),
   'unknownSavings',count(*) filter(where operational_review='avaliarCancelamento' and client_id is null and reseller_id is null and coalesce(cost_cents,0)<=0),
   'freeWithTracker',count(*) filter(where client_id is null and reseller_id is null and nullif(btrim(imei),'') is not null),
   'freeCost',coalesce(sum(cost_cents) filter(where client_id is null and reseller_id is null),0),
   'cancel',(select coalesce(sum(fee),0) from fees where state='cancelado'),
   'resume',(select coalesce(sum(fee),0) from fees where state='ativo'),
   'missingFees',(select count(*) from fees where fee is null),
   'pendingCancel',(select count(*) from public.chips where status='em_cancelamento'),
   'pendingResume',(select count(*) from public.chips where status='reativacao_solicitada'),
   'forecast',(select coalesce(sum((value->>'forecast')::bigint),0) from jsonb_each(public.reseller_finance_projection(p_month))),
   'issued',(select coalesce(sum(amount),0) from receivables where kind='issued'),
   'manual',(select coalesce(sum(amount),0) from receivables where kind='manual'),
   'installments',(select coalesce(sum(amount),0) from receivables where kind='installments'),
   'received',(select coalesce(sum(least(amount,coalesce(paid,0))),0) from receivables)
 ) into result from lines;
 return result;
end $$;
revoke all on function public.company_finance(text) from public,anon;
grant execute on function public.company_finance(text) to authenticated;
notify pgrst,'reload schema';
