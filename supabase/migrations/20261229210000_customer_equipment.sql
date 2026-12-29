-- Only expose aggregate counts. Keep the customer list under the caller's RLS.
create or replace function public.customer_tag_counts()
returns table(owner_id uuid, tags bigint) language sql stable security definer set search_path='' as $$
 select customer_id,count(*) from public.airtags
 where customer_id is not null and status='ativa' and (select public.is_active_user(auth.uid()))
 group by customer_id
$$;
revoke all on function public.customer_tag_counts() from public,anon;
grant execute on function public.customer_tag_counts() to authenticated;

create or replace function public.list_customers(p_filter jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 result jsonb;
 pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0)));
 q text:=lower(left(coalesce(p_filter->>'q',''),100));
 st text:=coalesce(p_filter->>'status','todos');
begin
 if not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 with f as (
  select c.* from public.customers c
  where (q='' or position(q in lower(c.name||' '||coalesce(c.nome_fantasia,'')||' '||c.document||' '||c.email||' '||c.phone))>0)
    and (st='todos' or c.active=(st='ativos'))
 ), p as (
  select f.*,row_number() over (order by
    case when p_filter->>'sort'='atualizado' then updated_at end desc,
    case when p_filter->>'sort'='nome_desc' then name end desc,name,id) as ord
  from f order by ord limit 25 offset pg*25
 )
 select jsonb_build_object('rows',coalesce(jsonb_agg(
   (to_jsonb(p)-'ord')||jsonb_build_object('chip_count',ch.chips,'tracker_count',ch.trackers,'tag_count',coalesce(t.tags,0))
   order by p.ord),'[]'::jsonb),'total',(select count(*) from f),'pageSize',25)
 into result from p left join public.customer_tag_counts() t on t.owner_id=p.id
 cross join lateral (
   select count(*) chips,count(distinct nullif(btrim(imei),'')) trackers
   from public.chips where client_id=p.id
 ) ch;
 return result;
end $$;

create or replace function public.clientes_resumo()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 return (with lines as (
   select client_id,nullif(btrim(imei),'') imei from public.chips where client_id is not null
 ), tags as (select * from public.customer_tag_counts())
 select jsonb_build_object(
 'total',count(*),'ativos',count(*) filter(where active),
 'com_chip',(select count(distinct client_id) from lines),
 'sem_chip',count(*)-(select count(distinct client_id) from lines),
 'novos_mes',count(*) filter(where created_at>=date_trunc('month',now())),
 'chips',(select count(*) from lines),
 'rastreadores',(select count(distinct imei) from lines),
 'com_rastreador',(select count(distinct client_id) from lines where imei is not null),
 'airtags',(select coalesce(sum(tags.tags),0) from tags),
 'com_airtag',(select count(*) from tags)
 ) from public.customers);
end $$;
notify pgrst,'reload schema';
