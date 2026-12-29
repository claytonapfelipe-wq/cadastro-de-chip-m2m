-- Internal financial panel. Never retroactively price archived invoices from live chips.
create function public.reseller_finance_projection(p_month text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 result jsonb;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
   raise exception 'Competência inválida' using errcode='22023';
 end if;
 with contracts as materialized (
   select r.id, i.id invoice, i.status, i.chips_cents, i.chip_count, a.report,
     case when i.id is null then (public.reseller_month_review(r.id,p_month)->>'total')::bigint else 0 end forecast,
     coalesce((v.breakdown->>'valor_unitario_chip_cents')::int,r.chip_unit_cents) rate
   from public.resellers r
   left join public.reseller_invoices i on i.reseller_id=r.id and i.competence=p_month
   left join public.reseller_closed_reports a on a.invoice_id=i.id
   left join public.reseller_vehicle_counts v on v.reseller_id=r.id and v.competence=p_month
   where r.active or i.id is not null
 ), costs as (
   select r.id,c.cost_cents cost from contracts r join public.chips c on c.reseller_id=r.id
   where r.invoice is null and c.status::text=any(public.reseller_billed_chip_statuses())
   union all
   select r.id,(j->>'custo_cents')::int from contracts r
   cross join lateral jsonb_array_elements(r.report->'linhas') j
   where j->>'situacao'=any(public.reseller_billed_chip_statuses())
 ), amounts as (
   select id,count(*) qty,sum(cost) cost,count(*) filter(where coalesce(cost,0)<=0) missing from costs group by id
 )
 select coalesce(jsonb_object_agg(r.id,jsonb_build_object(
   'forecast',r.forecast,
   'source',case when r.status='cancelada' then 'cancelled'
       when r.invoice is null then 'estimate' when r.report is null then 'legacy' else 'archive' end,
   'missing',coalesce(c.missing,0),
   'margin',case when r.status='cancelada' or (r.invoice is not null and r.report is null)
       or c.missing>0 or c.qty is null or r.chip_count<>c.qty then null
       else coalesce(r.chips_cents,r.rate*c.qty)-c.cost end
 )), '{}'::jsonb) into result from contracts r left join amounts c using(id);
 return result;
end $$;
revoke all on function public.reseller_finance_projection(text) from public,anon;
grant execute on function public.reseller_finance_projection(text) to authenticated;
notify pgrst,'reload schema';
