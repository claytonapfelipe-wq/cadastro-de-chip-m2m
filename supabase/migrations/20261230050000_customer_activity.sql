create index if not exists chip_history_customer_latest on public.chip_history ((after_data->>'client_id'),created_at desc,id desc);
create index if not exists customer_history_latest on public.customer_history (customer_id,created_at desc,id desc);
create index if not exists airtag_latest_audit on public.audit_log(created_at desc) where entity_type='airtag';
-- One authenticated lookup per page. Financial amounts are in centavos.
create or replace function public.customer_summaries(p_ids uuid[]) returns jsonb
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
   count(*) filter(where live and net>0 and net<case months when 1 then 3500 when 3 then 9500 when 6 then 19000 when 12 then 36000 end) review,
   count(*) filter(where live and months=1 and net between 1 and 3499) below_floor,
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
  'latest',case when h.created_at is not null then jsonb_build_object(
   'at',h.created_at,'actor',coalesce(h.actor_name,'Autor não registrado'),'action',h.action,
   'fields',case when h.action='cliente_editado' then (
     select string_agg(k,' · ' order by k) from unnest(array['name','email','phone','document','whatsapp','telefone_secundario','cep','logradouro','numero','bairro','cidade','uf','complemento','observacoes','pais','ponto_referencia','nome_fantasia','responsavel','cpf_responsavel','rg_ie','data_nascimento_fundacao']) k
     where h.b->k is distinct from h.n->k) end,
   'old',coalesce(h.b->>'plan_cents',h.b->>'sale_cents'),
   'new',coalesce(h.n->>'plan_cents',h.n->>'sale_cents'),
   'oldMonths',coalesce(h.b->>'plan_months','1'),'months',coalesce(h.n->>'plan_months','1')
  ) end,
  'lines',coalesce(l.on_count,0),'otherLines',coalesce(l.off_count,0),
  'trackers',coalesce(l.trackers,0),'otherTrackers',coalesce(l.other_trackers,0),
  'tags',coalesce(t.live,0),'otherTags',coalesce(t.other,0),
  'missing',coalesce(l.missing,0),'tagMissing',coalesce(t.missing,0),
  'review',coalesce(l.review,0),'floor',coalesce(l.below_floor,0),
  'lineMonthly',round(coalesce(l.annual,0)/12.0),
  'monthly',round((coalesce(l.annual,0)+coalesce(t.annual,0))/12.0)
 )),'{}'::jsonb)
 from public.customers c left join chips l using(id) left join tags t using(id)
 left join lateral (
   select * from (
    (select created_at,actor_name,action,before_data b,after_data n,1 priority
     from public.customer_history where customer_id=c.id order by created_at desc,id desc limit 1)
    union all
    (select created_at,actor_name,action,before_data,after_data,2
     from public.chip_history where after_data->>'client_id'=c.id::text
     order by created_at desc,id desc limit 1)
    union all
    (select a.created_at,p.full_name,a.action,a.before_data,a.after_data,3
     from public.audit_log a left join public.profiles p on p.id=a.actor_id
     where a.entity_type='airtag' and (a.after_data->>'customer_id'=c.id::text or a.before_data->>'customer_id'=c.id::text)
     order by a.created_at desc,a.id desc limit 1)
   ) events order by created_at desc,priority limit 1
 ) h on true
 where c.id=any(p_ids));
end $$;
revoke all on function public.customer_summaries(uuid[]) from public,anon;
grant execute on function public.customer_summaries(uuid[]) to authenticated;

-- Existing contracts may still be maintained without changing the agreed price.
create function public.enforce_customer_monthly_minimum() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.client_id is not null and new.reseller_id is null and new.status='ativo'
   and coalesce(new.plan_months,1)=1 and coalesce(new.plan_cents,new.sale_cents,0)<3500
   and (new.client_id,new.sale_cents,new.plan_months,new.plan_cents)
    is distinct from (old.client_id,old.sale_cents,old.plan_months,old.plan_cents)
 then raise exception 'O plano mensal exige no mínimo R$ 35,00 por veículo.' using errcode='22023'; end if;
 return new;
end $$;
create trigger check_customer_monthly_price after update on public.chips
for each row execute function public.enforce_customer_monthly_minimum();
