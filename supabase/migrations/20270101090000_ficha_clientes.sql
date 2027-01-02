-- Agrega os serviços antes da paginação. Apenas o resumo de quatro cadastros segue para o painel.
create function public.customer_board(p_filter jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 q text:=lower(trim(left(coalesce(p_filter->>'q',''),100)));
 term text:=regexp_replace(q,'[^a-z0-9]','','g');
 st text:=coalesce(p_filter->>'status','todos');
 pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0)));
 plan text:=coalesce(p_filter->>'cycle','all');
begin
 if not coalesce(public.is_active_user(auth.uid()),false) then raise insufficient_privilege;end if;
 return (with services as (
 select client_id id,vehicle_plate plate,imei,msisdn phone,status='ativo' live,
 'chip' kind,coalesce(plan_months,1) months,plan_due due,coalesce(plan_cents,sale_cents,0) amount,
 tracker_mode is null pending from public.chips where client_id is not null and reseller_id is null
 union all
 select customer_id,null,null,null,status='ativa','tag',coalesce(plan_months,1),plan_due,coalesce(plan_cents,0),false from public.airtags where customer_id is not null
 union all
 select l.customer,l.plate,l.imei,l.phone,c.active,'own',1,null,l.platform,false from cb_fleet.lines l join public.customers c on l.customer=c.id where l.discarded is null
 ), totals as (
 select id,count(*) filter(where live and kind='chip') live_lines,
 count(*) filter(where live and pending) pending_modes,
 bool_or(live) has_service,
 count(distinct nullif(upper(trim(plate)),'')) filter(where live) vehicles,
 count(distinct nullif(trim(imei),'')) filter(where live) devices,
 count(*) filter(where kind='chip') chip_count,
 count(*) filter(where live and (pending or (kind='tag' and amount<=0) or
  (kind='chip' and amount<case months when 1 then 3500 when 3 then 9500 when 6 then 19000 when 12 then 36000 end))) flags,
 array_agg(distinct months order by months) filter(where live and (kind<>'own' or amount>0)) cycles,
 sum(amount) filter(where live) cycle_total,
 jsonb_agg(distinct jsonb_build_array(due,months)) filter(where live and due is not null) dates,
 bool_or(term<>'' and (position(term in regexp_replace(lower(plate),'[^a-z0-9]','','g'))>0 or position(term in regexp_replace(phone,'[^0-9]','','g'))>0)) matched
 from services group by id
 ), f as (
 select c.*,coalesce(t.live_lines,0) live_lines,coalesce(t.pending_modes,0) pending_modes,
 coalesce(t.has_service,false) has_service,coalesce(t.chip_count,0) chip_count,
 coalesce(t.vehicles,0) vehicles,coalesce(t.devices,0) devices,coalesce(t.cycles,'{}') cycles,
 coalesce(t.dates,'[]') dates,t.cycle_total,coalesce(t.flags,0)+case when not c.active and t.live_lines>0 then 1 else 0 end flags
 from public.customers c left join totals t on t.id=c.id
 where (q='' or t.matched or position(q in lower(concat_ws(' ',c.name,c.nome_fantasia,c.document,c.email,c.phone)))>0)
 and case st when 'modalidade' then t.pending_modes>0 when 'carteira' then c.active and t.has_service
 when 'conferencia' then c.active and not coalesce(t.has_service,false)
 else st='todos' or c.active=(st='ativos') end
 and (plan='all' or plan=any(t.cycles::text[]) or (plan='mixed' and cardinality(t.cycles)>1) or (plan='none' and t.cycles is null))
 ), filtered as (select * from f where coalesce(p_filter->>'alerts','0')<>'1' or flags>0),
 page as (select *,row_number() over(order by case when p_filter->>'sort'='atualizado' then updated_at end desc,
 case when p_filter->>'sort'='nome_desc' then name end desc,name,id) ord from filtered order by ord limit 4 offset pg*4)
 select jsonb_build_object('total',(select count(*) from filtered),'pageSize',4,'rows',coalesce(jsonb_agg(to_jsonb(page)-'ord' order by ord),'[]')) from page);
end $$;
revoke all on function public.customer_board(jsonb) from public,anon;
grant execute on function public.customer_board(jsonb) to authenticated;
