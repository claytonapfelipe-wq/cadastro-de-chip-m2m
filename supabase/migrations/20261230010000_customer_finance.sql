CREATE OR REPLACE FUNCTION public.list_customers(p_filter jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
 result jsonb;
 pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0)));
 q text:=lower(left(coalesce(p_filter->>'q',''),100));
 st text:=coalesce(p_filter->>'status','todos');
begin
 if not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 with f as (
  select c.*, svc.live_lines,svc.has_service from public.customers c
  cross join lateral (
    select count(*) live_lines, count(*)>0 or exists(select 1 from public.customer_tag_counts() t where t.owner_id=c.id) has_service
    from public.chips where client_id=c.id and status='ativo'
  ) svc
  where (q='' or position(q in lower(c.name||' '||coalesce(c.nome_fantasia,'')||' '||c.document||' '||c.email||' '||c.phone))>0)
    and case st when 'carteira' then c.active and svc.has_service
       when 'conferencia' then c.active and not svc.has_service
       else st='todos' or c.active=(st='ativos') end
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
end $function$
;
alter table public.chips add column gross_cents integer;
alter table public.airtags add column gross_cents integer;

-- A previous holder's discount never follows a transfer or an independent price edit.
create function public.clear_old_gross() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='chips' then
   if old.client_id is distinct from new.client_id then new.gross_cents:=null; end if;
 else
   if old.customer_id is distinct from new.customer_id then new.gross_cents:=null; end if;
 end if;
 if (old.plan_cents,old.plan_months) is distinct from (new.plan_cents,new.plan_months)
 and current_setting('app.plan_edit',true) is distinct from 'yes' then new.gross_cents:=null; end if;
 return new;
end $$;
create trigger zz_clear_gross before update on public.chips for each row execute function public.clear_old_gross();
create trigger zz_clear_gross before update on public.airtags for each row execute function public.clear_old_gross();

create function public.customer_portfolio(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_active_user(auth.uid()) or auth.uid() is null then raise insufficient_privilege; end if;
 return (select jsonb_build_object('active',cu.active,
 'cancelled',(select count(*) from public.chips where client_id=p_id and status='cancelado'),
 'trackers',(select count(distinct nullif(btrim(imei),'')) from public.chips where client_id=p_id and status='ativo'),
 'items',coalesce((select jsonb_agg(t order by kind,label,id) from (
 select 'chip' kind,id,revision,concat_ws(' • ',coalesce(msisdn,iccid),vehicle_plate) label,
 coalesce(plan_months,1) months,plan_due due,plan_start started,coalesce(plan_cents,sale_cents,0) net,gross_cents gross
 from public.chips where client_id=p_id and status='ativo' and reseller_id is null
 union all
 select 'tag',id,revision,name||' • '||serial,plan_months,plan_due,null,plan_cents,gross_cents from public.airtags where customer_id=p_id and status='ativa'
 ) t),'[]'::jsonb)) from public.customers cu where cu.id=p_id);
end $$;

create function public.update_customer_prices(p_id uuid,p_items jsonb,p_months int,p_due date,p_discount int,p_percent boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
 item record; b jsonb; n jsonb; total bigint; off_cents bigint; cumulative bigint:=0; used bigint:=0; net int;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_due is null or p_months is null or p_months not in (1,3,6,12) or p_percent is null or p_discount is null or p_discount<0
 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 500 then raise invalid_parameter_value; end if;
 select sum(gross) into total from jsonb_to_recordset(p_items) x(gross int);
 off_cents:=case when p_percent then round(total::numeric*p_discount/10000) else p_discount end;
 if total is null or off_cents>=total or (select count(distinct id) from jsonb_to_recordset(p_items) x(id uuid))<>jsonb_array_length(p_items) then raise invalid_parameter_value; end if;
 perform set_config('app.plan_edit','yes',true);
 perform set_config('app.chip_action','chip_editado',true);
 for item in select * from jsonb_to_recordset(p_items) x(id uuid,kind text,revision int,gross int) order by id loop
  if item.gross is null or item.gross<=0 then raise invalid_parameter_value; end if;
  cumulative:=cumulative+item.gross;
  net:=item.gross-(round(off_cents::numeric*cumulative/total)-used);
  used:=used+item.gross-net;
  if round(net::numeric/p_months)<1 then raise invalid_parameter_value; end if;
  if item.kind='chip' then
   select to_jsonb(c) into b from public.chips c where id=item.id and revision=item.revision and client_id=p_id and status='ativo' and reseller_id is null and (plan_start is null or plan_start<=p_due) for update;
   if not found then raise serialization_failure; end if;
   update public.chips set gross_cents=item.gross,plan_customer=p_id,plan_months=p_months,plan_due=p_due,plan_cents=net,sale_cents=round(net::numeric/p_months)
   where id=item.id returning to_jsonb(chips.*) into n;
  elsif item.kind='tag' then
   select to_jsonb(t) into b from public.airtags t where id=item.id and revision=item.revision and customer_id=p_id and status='ativa' for update;
   if not found then raise serialization_failure; end if;
   update public.airtags set gross_cents=item.gross,plan_months=p_months,plan_due=p_due,plan_cents=net,revision=revision+1,updated_at=now()
   where id=item.id returning to_jsonb(airtags.*) into n;
  else raise invalid_parameter_value; end if;
  perform public.customer_event(p_id,case when item.kind='chip' then item.id end,'plano_atualizado',b,n||jsonb_build_object('discount',p_discount,'percent',p_percent));
 end loop;
 perform 1 from public.customers where id=p_id and active for update;
 if not found then raise serialization_failure; end if;
 perform set_config('app.plan_edit','no',true);
end $$;
revoke all on function public.customer_portfolio(uuid), public.update_customer_prices(uuid,jsonb,int,date,int,boolean) from public,anon;
grant execute on function public.customer_portfolio(uuid), public.update_customer_prices(uuid,jsonb,int,date,int,boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.company_finance(p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          case when plan_due is null or plan_months is null then sale_cents else plan_cents end amount,gross_cents
   from lines where customer_active and reseller_id is null
   union all
   select true,t.customer_id,t.plan_due,t.plan_months,t.plan_cents,t.gross_cents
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
   'discounts',(select coalesce(sum(gross_cents-amount),0) from due_plans where payable and gross_cents>amount),
   'monthly',(select coalesce(round(sum(amount::numeric/coalesce(months,1))),0) from plans),
   'stockCost',coalesce(sum(cost_cents) filter(where operational_review='emEstoque' and client_id is null and reseller_id is null),0),
   'pendingCost',(select coalesce(sum(cost_cents),0) from public.chips where status='em_cancelamento'),
   'pendingMissing',(select count(*) from public.chips where status='em_cancelamento' and coalesce(cost_cents,0)=0),
   'inactiveOwners',count(distinct client_id) filter(where not customer_active),
   'unpaidLines',count(*) filter(where reseller_id is null and (customer_active is not true or coalesce(sale_cents,0)=0)),
   'noEquipment',(select count(*) from public.customers cu where cu.active and not exists(select 1 from public.chips where client_id=cu.id and status='ativo') and not exists(select 1 from public.airtags where customer_id=cu.id and status='ativa')),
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
end $function$
;
alter table public.customers add column stopped_at timestamptz, add column stop_reason text, add column stop_balance text;
create function public.stop_customer(p_id uuid,p_revision int,p_lines jsonb,p_reason text,p_balance text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if coalesce(length(trim(p_reason)),0) not between 1 and 250 or p_balance is null or p_balance not in ('A conferir','Quitado','Em aberto','Protesto') then raise invalid_parameter_value; end if;
 perform public.deactivate_reviewed_customer(p_id,p_revision,p_lines);
 update public.customers set stop_reason=trim(p_reason),stop_balance=p_balance,stopped_at=now() where id=p_id;
 perform public.customer_event(p_id,null,'motivo_desativacao',null,jsonb_build_object('motivo',trim(p_reason),'situacao',p_balance));
end $$;
revoke all on function public.stop_customer(uuid,int,jsonb,text,text) from public,anon;
grant execute on function public.stop_customer(uuid,int,jsonb,text,text) to authenticated;
