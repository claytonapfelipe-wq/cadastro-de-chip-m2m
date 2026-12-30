-- One authenticated lookup per page. Financial amounts are in centavos.
create function public.customer_summaries(p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if cardinality(p_ids)>500 then raise invalid_parameter_value; end if;
 return (with lines as (
  select client_id id,status='ativo' live,nullif(trim(imei),'') tracker,
   coalesce(plan_cents,sale_cents,0) net,coalesce(plan_months,1) months
  from public.chips where client_id=any(p_ids) and reseller_id is null
 ), chips as (
  select id,count(*) filter(where live) on_count,count(*) filter(where not live) off_count,
   count(distinct tracker) filter(where live) trackers,
   count(distinct tracker)-count(distinct tracker) filter(where live) other_trackers,
   count(*) filter(where live and net<=0) missing,
   count(*) filter(where live and net>0 and net<3500*months) review,
   count(*) filter(where live and months=1 and net between 1 and 2999) below_floor,
   sum(net::bigint*(12/months)) filter(where live) annual
  from lines group by id
 ), tags as (
  select customer_id id,count(*) filter(where status='ativa') live,
   count(*) filter(where status<>'ativa') other,
   count(*) filter(where status='ativa' and coalesce(plan_cents,0)<=0) missing,
   sum(plan_cents::bigint*(12/plan_months)) filter(where status='ativa') annual
  from public.airtags where customer_id=any(p_ids) group by customer_id
 )
 select coalesce(jsonb_object_agg(c.id,jsonb_build_object(
  'lines',coalesce(l.on_count,0),'otherLines',coalesce(l.off_count,0),
  'trackers',coalesce(l.trackers,0),'otherTrackers',coalesce(l.other_trackers,0),
  'tags',coalesce(t.live,0),'otherTags',coalesce(t.other,0),
  'missing',coalesce(l.missing,0),'tagMissing',coalesce(t.missing,0),
  'review',coalesce(l.review,0),'floor',coalesce(l.below_floor,0),
  'lineMonthly',round(coalesce(l.annual,0)/12.0),
  'monthly',round((coalesce(l.annual,0)+coalesce(t.annual,0))/12.0)
 )),'{}'::jsonb)
 from public.customers c left join chips l using(id) left join tags t using(id)
 where c.id=any(p_ids));
end $$;
revoke all on function public.customer_summaries(uuid[]) from public,anon;
grant execute on function public.customer_summaries(uuid[]) to authenticated;
