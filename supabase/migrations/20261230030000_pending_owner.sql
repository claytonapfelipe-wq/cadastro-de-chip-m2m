-- Null represents unverified ownership. Keep the plan and charge unchanged.
CREATE OR REPLACE FUNCTION public.assign_service_plan(p_mode text, p_months integer, p_start date, p_due date, p_chip uuid, p_revision integer, p_expected_customer uuid, p_customer uuid, p_model text DEFAULT NULL::text, p_plate text DEFAULT NULL::text, p_confirm boolean DEFAULT false, p_imei text DEFAULT NULL::text, p_sale_cents integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.chips;
  b jsonb;
  n jsonb;
  action text;
  plate text := nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),'');
  model text := nullif(btrim(p_model),'');
  imei_novo text := nullif(regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g'), '');
  venda int := nullif(p_sale_cents, 0);
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select * into r from public.chips where id = p_chip for update;
  if not found then
    raise exception 'Chip não encontrado' using errcode='P0002';
  end if;

  if r.revision is distinct from p_revision
     or r.client_id is distinct from p_expected_customer then
    raise exception 'Vínculo alterado por outro usuário; atualize.' using errcode='40001';
  end if;

  if not coalesce(p_confirm, false) then
    raise exception 'Confirme explicitamente o vínculo ou transferência.' using errcode='22023';
  end if;

  perform 1 from public.customers where id in (r.client_id, p_customer) order by id for update;

  if p_customer is not null and r.reseller_id is not null then
    raise exception 'Chip esta com o revendedor %. Desvincule antes de passar ao cliente.',
      coalesce((select coalesce(trade_name, legal_name, name) from public.resellers where id = r.reseller_id), 'desconhecido')
      using errcode='22023';
  end if;

  if p_customer is not null
     and not exists (select 1 from public.customers where id = p_customer and active) then
    raise exception 'Selecione cliente ativo.' using errcode='22023';
  end if;

  if length(model) > 120
     or (plate is not null and plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') then
    raise exception 'Modelo muito longo ou placa inválida.' using errcode='22023';
  end if;

  -- ---------------------------------------------------------------------
  -- A ÚNICA trava do sistema, a pedido do dono:
  -- indo para um cliente, a linha precisa ter valor de venda.
  -- Já tendo valor, não precisa informar de novo.
  -- ---------------------------------------------------------------------
  if p_customer is not null
     and coalesce(r.sale_cents, 0) = 0
     and coalesce(venda, 0) = 0 then
    raise exception 'Informe o valor mensal da venda desta linha para vinculá-la. Sem ele o lucro não fecha no painel.'
      using errcode='22023';
  end if;

  if imei_novo is not null and length(imei_novo) <> 15 then
    raise warning 'IMEI com % dígitos (o normal é 15). Gravando assim mesmo.', length(imei_novo);
  end if;

  if p_customer is null or p_months is null or p_months not in (1,3,6,12)
     or p_start is null or p_due is null or p_due < p_start
     or p_mode not in ('compra','locacao','pendente') or p_mode is null
     or venda is null or venda not between 1 and 100000000
     or round(venda::numeric / p_months) < 1 then
    raise exception 'Revise modalidade, valor e datas do plano.' using errcode='22023';
  end if;
  action := case
    when p_customer is null then 'chip_desvinculado'
    when r.client_id is null then 'chip_vinculado'
    when r.client_id = p_customer then 'veiculo_editado'
    else 'chip_transferido' end;

  b := to_jsonb(r);
  perform set_config('app.chip_action', action, true);

  update public.chips
     set client_id = p_customer,
         vehicle_model = model,
         vehicle_plate = plate,
         imei = coalesce(imei_novo, imei),
         plan_customer = p_customer, tracker_mode = nullif(p_mode,'pendente'), plan_months = p_months,
         plan_start = p_start, plan_due = p_due, plan_cents = venda,
         sale_cents = round(venda::numeric / p_months)::int
   where id = p_chip
  returning to_jsonb(chips.*) into n;

  if r.client_id is not null then
    perform public.customer_event(r.client_id, p_chip, action, b, n);
  end if;
  if p_customer is not null and p_customer is distinct from r.client_id then
    perform public.customer_event(p_customer, p_chip, action, b, n);
  end if;
end $function$
;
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
  select c.*, svc.live_lines,svc.pending_modes,svc.has_service from public.customers c
  cross join lateral (
    select count(*) live_lines, count(*) filter(where tracker_mode is null) pending_modes, count(*)>0 or exists(select 1 from public.customer_tag_counts() t where t.owner_id=c.id) has_service
    from public.chips where client_id=c.id and status='ativo'
  ) svc
  where (q='' or position(q in lower(c.name||' '||coalesce(c.nome_fantasia,'')||' '||c.document||' '||c.email||' '||c.phone))>0)
    and case st when 'modalidade' then svc.pending_modes>0 when 'carteira' then c.active and svc.has_service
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
CREATE OR REPLACE FUNCTION public.clientes_resumo()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare first_day timestamptz:=date_trunc('month',now(),'America/Sao_Paulo');
begin
 if not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 return (with lines as (
   select client_id,status,nullif(btrim(imei),'') imei from public.chips where client_id is not null
 ), tags as (select * from public.customer_tag_counts())
 select jsonb_build_object(
 'total',count(*),'ativos',count(*) filter(where active),
 'carteira',count(*) filter(where active and (id in (select client_id from lines where status='ativo') or id in (select owner_id from tags))),
 'pending_modes',(select count(*) from public.chips where client_id is not null and status='ativo' and tracker_mode is null),
 'alertas',count(*) filter(where not active and id in (select client_id from lines where status='ativo')),
 'reativados',(select count(distinct customer_id) from public.customer_history where action='cliente_reativado' and created_at>=first_day),
 'desativados',(select count(distinct customer_id) from public.customer_history where action='cliente_inativado' and created_at>=first_day),
 'com_chip',(select count(distinct client_id) from lines),
 'sem_chip',count(*)-(select count(distinct client_id) from lines),
 'novos_mes',count(*) filter(where created_at>=first_day),
 'chips',(select count(*) from lines),
 'rastreadores',(select count(distinct imei) from lines),
 'com_rastreador',(select count(distinct client_id) from lines where imei is not null),
 'airtags',(select coalesce(sum(tags.tags),0) from tags),
 'com_airtag',(select count(*) from tags)
 ) from public.customers);
end $function$
;
notify pgrst,'reload schema';
