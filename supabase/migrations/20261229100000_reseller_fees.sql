drop trigger if exists trg_chips_ativar_vinculo_revendedor on public.chips;
-- Runs after chips_validate checks the original assignment and before audit/history.
create or replace function public.activate_new_customer_chip() returns trigger
language plpgsql set search_path='' as $$
declare
  linked_on date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if num_nonnulls(new.client_id,new.reseller_id)=1
     and (tg_op='INSERT' or new.client_id is distinct from old.client_id or new.reseller_id is distinct from old.reseller_id)
     and new.status='aguardando_ativacao'
     and new.cancellation_effective_at is null and new.cancellation_sent_at is null
     and new.reactivation_requested_at is null and new.disposed_at is null then
    if new.purchase_date > linked_on then
      raise exception 'A ativação não pode ser anterior à compra.' using errcode='22023';
    end if;
    new.status := 'ativo';
    new.activation_date := linked_on;
  end if;
  return new;
end $$;
revoke all on function public.activate_new_customer_chip() from public,anon,authenticated;
create or replace trigger chips_zz_activate_customer before insert or update of client_id,reseller_id on public.chips
for each row execute function public.activate_new_customer_chip();


-- Capture completed transitions, not mutable chip balances. Serialize with invoice creation.
create table public.reseller_fee_events (
 id bigint generated always as identity primary key,
 reseller_id uuid not null references public.resellers,
 chip_id uuid not null references public.chips,
 occurred_at timestamptz not null default statement_timestamp(),
 competence text not null,
 kind text not null check(kind in ('cancel','resume')),
 cents int not null check(cents>=0)
);
create index reseller_fee_month on public.reseller_fee_events(reseller_id,competence);
alter table public.reseller_fee_events enable row level security;
revoke all on public.reseller_fee_events from public,anon,authenticated;

create function public.record_reseller_fee() returns trigger language plpgsql security definer set search_path='' as $$
declare
 owner_id uuid := coalesce(old.reseller_id,new.reseller_id);
 period date := date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 event_kind text;
 amount int;
begin
 if owner_id is null or old.status is not distinct from new.status then return new; end if;
 if new.status='cancelado' and old.status <> 'reativacao_solicitada'
    and coalesce(new.exit_kind,'cancelamento')='cancelamento' then
   event_kind:='cancel'; amount:=new.cancellation_fee_cents;
 elsif new.status='ativo' and old.status in ('cancelado','reativacao_solicitada') then
   event_kind:='resume'; amount:=new.reactivation_fee_cents;
 else return new;
 end if;
 perform 1 from public.resellers where id=owner_id for update;
 while exists(select from public.reseller_invoices where reseller_id=owner_id and competence=to_char(period,'YYYY-MM')) loop
   period:=(period+interval '1 month')::date;
 end loop;
 insert into public.reseller_fee_events(reseller_id,chip_id,competence,kind,cents)
 values(owner_id,new.id,to_char(period,'YYYY-MM'),event_kind,amount);
 return new;
end $$;
revoke all on function public.record_reseller_fee() from public,anon,authenticated;
create trigger reseller_fee_completed after update on public.chips
for each row execute function public.record_reseller_fee();

create function public.reseller_fees(uuid,text)
returns table(n_cancel int,cancel int,n_resume int,resume int)
language sql stable set search_path='' as $$
 select count(*) filter(where kind='cancel')::int,coalesce(sum(cents) filter(where kind='cancel'),0)::int,
 count(*) filter(where kind='resume')::int,coalesce(sum(cents) filter(where kind='resume'),0)::int
 from public.reseller_fee_events where reseller_id=$1 and competence=$2
$$;
revoke all on function public.reseller_fees(uuid,text) from public,anon,authenticated;
alter table public.reseller_invoices add column reactivation_cents int not null default 0 check(reactivation_cents>=0);

CREATE OR REPLACE FUNCTION public.reseller_count_snapshot(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  fee_row record;
  r public.resellers;
  v_veh int; v_sub int; v_serv int; v_chips int; v_chipvalor int;
  v_total int; v_det jsonb; v_bruto int;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  -- Não reabre contagem de competências já faturadas, mesmo por chamadas legadas.
  select * into r from public.resellers where id = p_reseller for update;
  if exists (select 1 from public.reseller_invoices
             where reseller_id=p_reseller and competence=p_competence) then
    raise exception 'A competência já tem fatura registrada; a contagem está congelada.' using errcode='22023';
  end if;
  if not found then raise exception 'Revendedor nao encontrado.' using errcode='P0002'; end if;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_bruto := public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents);
  v_sub := greatest(v_bruto, r.minimum_cents);

  select coalesce(sum(quantity * unit_cents),0) into v_serv
    from public.reseller_charges where reseller_id = p_reseller and active;

  -- chips: todo vinculado, menos cancelado e descartado
  v_chips := public.reseller_billed_chips(p_reseller);
  v_chipvalor := v_chips * r.chip_unit_cents;

  select * into fee_row from public.reseller_fees(p_reseller,p_competence);
  v_total := v_sub + v_serv + v_chipvalor + fee_row.cancel + fee_row.resume;

  v_det := jsonb_build_object(
    'veiculos', v_veh,
    'valor_veiculos_cents', v_sub,
    'minimo_aplicado', v_bruto < r.minimum_cents,
    'minimo_cents', r.minimum_cents,
    'faixas', to_jsonb(r.band_cents),
    'modo_preco', r.pricing_mode,
    'valor_unitario_placa_cents', r.vehicle_unit_cents,
    'chips_cobrados', v_chips,
    'valor_unitario_chip_cents', r.chip_unit_cents,
    'valor_chips_cents', v_chipvalor,
    'servicos_cents', v_serv,
    'reativacoes', fee_row.n_resume, 'valor_reativacoes_cents', fee_row.resume,
    'cancelamentos', fee_row.n_cancel,
    'valor_cancelamentos_cents', fee_row.cancel,
    'total_cents', v_total,
    'conferido_em', now());

  insert into public.reseller_vehicle_counts
    (reseller_id, competence, vehicles, chip_count, calculated_cents, breakdown, notes, created_by)
  values (p_reseller, p_competence, v_veh, v_chips, v_total, v_det, null, auth.uid())
  on conflict (reseller_id, competence) do update set
    vehicles = excluded.vehicles,
    chip_count = excluded.chip_count,
    calculated_cents = excluded.calculated_cents,
    breakdown = excluded.breakdown;

  return v_det;
end $function$;

CREATE OR REPLACE FUNCTION public.build_service_order(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  fee_row record;
  r public.resellers;
  v_limites constant integer[] := array[50,80,100,150,200,500,800];
  v_veh int; v_chips int; v_subst int;
  v_bruto int; v_veic int; v_serv int; v_chip int; v_total int;
  v_itens jsonb; v_faixas jsonb; v_charges jsonb; v_nome text;
  v_itens_veiculo jsonb; v_chip_sum jsonb;
begin
  select * into r from public.resellers where id = p_reseller;
  if not found then raise exception 'Revendedor não encontrado.' using errcode='P0002'; end if;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_bruto := public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents);
  v_veic := greatest(v_bruto, r.minimum_cents);

  -- todo chip vinculado é cobrado, menos cancelado e descartado
  v_chips := public.reseller_billed_chips(p_reseller);
  v_chip_sum := public.reseller_chip_summary(p_reseller, p_competence);

  select * into fee_row from public.reseller_fees(p_reseller,p_competence);
  select count(*) into v_subst from public.chips
   where reseller_id = p_reseller and exit_kind = 'substituicao'
     and coalesce(cancellation_effective_at, updated_at) >= (p_competence || '-01')::date
     and coalesce(cancellation_effective_at, updated_at) < ((p_competence || '-01')::date + interval '1 month');

  v_chip := v_chips * r.chip_unit_cents;

  select coalesce(sum(quantity * unit_cents),0),
         coalesce(jsonb_agg(jsonb_build_object(
            'label', label, 'kind', kind, 'quantity', quantity,
            'unit_cents', unit_cents, 'total_cents', quantity * unit_cents
          ) order by label), '[]'::jsonb)
    into v_serv, v_charges
    from public.reseller_charges where reseller_id = p_reseller and active;

  v_total := v_veic + v_chip + fee_row.cancel + fee_row.resume + v_serv;

  if r.pricing_mode = 'unitario' then
    v_faixas := '[]'::jsonb;
    v_itens_veiculo := jsonb_build_object(
      'tipo','veiculos','titulo','Veículos',
      'quantidade', v_veh, 'unit_cents', r.vehicle_unit_cents, 'total_cents', v_veic,
      'faixas', v_faixas, 'modo_preco','unitario',
      'valor_unitario_placa_cents', r.vehicle_unit_cents,
      'minimo_aplicado', v_bruto < r.minimum_cents, 'minimo_cents', r.minimum_cents);
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'faixa', f.rotulo, 'quantidade', f.qtd, 'unit_cents', f.valor,
             'total_cents', f.qtd * f.valor) order by f.ordem), '[]'::jsonb)
      into v_faixas
    from (
      select i as ordem,
             case i when 1 then 'até 50' when 2 then '51 a 80' when 3 then '81 a 100'
                    when 4 then '101 a 150' when 5 then '151 a 200' when 6 then '201 a 500'
                    when 7 then '501 a 800' else 'acima de 800' end as rotulo,
             greatest(0, least(v_veh, coalesce(v_limites[i], v_veh))
                       - coalesce(v_limites[i-1], 0)) as qtd,
             coalesce(r.band_cents[i], 0) as valor
      from generate_subscripts(v_limites, 1) i
    ) f
    where f.qtd > 0;

    v_itens_veiculo := jsonb_build_object(
      'tipo','veiculos','titulo','Veículos',
      'quantidade', v_veh, 'total_cents', v_veic, 'faixas', v_faixas, 'modo_preco','faixas',
      'minimo_aplicado', v_bruto < r.minimum_cents, 'minimo_cents', r.minimum_cents);
  end if;

  v_itens := jsonb_build_array(
    v_itens_veiculo,
    jsonb_build_object('tipo','chips_ativos','titulo','Chips',
      'quantidade', v_chips, 'unit_cents', r.chip_unit_cents, 'total_cents', v_chip,
      'observacao','Todos os chips vinculados, inclusive aguardando ativação e sem uso.',
      'detalhe', jsonb_build_object(
        'ativos', coalesce((v_chip_sum ->> 'ativos')::int, 0),
        'aguardando_ativacao', coalesce((v_chip_sum ->> 'sem_uso')::int, 0),
        'cancelados_nao_cobrados', coalesce((v_chip_sum ->> 'cancelados')::int, 0))),
    jsonb_build_object('tipo','cancelamentos','titulo','Cancelamentos',
      'quantidade', fee_row.n_cancel, 'total_cents', fee_row.cancel,
      'observacao','A operadora cobra a taxa em cada cancelamento.'),
    jsonb_build_object('tipo','reativacoes','titulo','Reativações',
      'quantidade', fee_row.n_resume, 'total_cents', fee_row.resume),
    jsonb_build_object('tipo','substituicoes','titulo','Substituições de linha',
      'quantidade', v_subst, 'unit_cents', 0, 'total_cents', 0,
      'observacao','Linha trocada por outra: sem custo de cancelamento.'),
    jsonb_build_object('tipo','servicos','titulo','Serviços e módulos',
      'quantidade', coalesce(jsonb_array_length(v_charges),0),
      'total_cents', v_serv, 'itens', v_charges)
  );

  v_nome := coalesce(nullif(r.legal_name,''), r.name);

  return jsonb_build_object(
    'revendedor', v_nome, 'competencia', p_competence, 'emitido_em', now(),
    'itens', v_itens, 'total_cents', v_total,
    'modo_preco', r.pricing_mode, 'valor_unitario_placa_cents', r.vehicle_unit_cents,
    'detalhe', jsonb_build_object(
      'veiculos_cents', v_veic, 'chips_cents', v_chip,
      'cancelamentos_cents', fee_row.cancel, 'reativacoes_cents', fee_row.resume, 'servicos_cents', v_serv));
end $function$;


-- Keep saved vehicle/service values. Refresh the chip quantity and fees until issuance.
create function public.refresh_open_chip_count(c public.reseller_vehicle_counts)
returns public.reseller_vehicle_counts language plpgsql stable set search_path='' as $$
declare
 fee_row record;
 qty int;
 chips int;
begin
 if c.reseller_id is null or not (c.breakdown ? 'valor_chips_cents') then return c; end if;
 select * into fee_row from public.reseller_fees(c.reseller_id,c.competence);
 qty:=public.reseller_billed_chips(c.reseller_id);
 chips:=qty*(c.breakdown->>'valor_unitario_chip_cents')::int;
 c.calculated_cents:=c.calculated_cents-(c.breakdown->>'valor_chips_cents')::int
   -coalesce((c.breakdown->>'valor_cancelamentos_cents')::int,0)
   -coalesce((c.breakdown->>'valor_reativacoes_cents')::int,0)+chips+fee_row.cancel+fee_row.resume;
 c.chip_count:=qty;
 c.breakdown:=c.breakdown||jsonb_build_object('chips_cobrados',qty,'valor_chips_cents',chips,
 'cancelamentos',fee_row.n_cancel,'valor_cancelamentos_cents',fee_row.cancel,
 'reativacoes',fee_row.n_resume,'valor_reativacoes_cents',fee_row.resume,'total_cents',c.calculated_cents);
 return c;
end $$;
revoke all on function public.refresh_open_chip_count(public.reseller_vehicle_counts) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.close_reseller_count_and_register_invoice(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 v_user uuid:=auth.uid();
 v_r public.resellers;
 v_count public.reseller_vehicle_counts;
 v_invoice public.reseller_invoices;
 v_cycle jsonb;
 v_break jsonb;
 v_vehicles integer;
 v_chips integer;
 v_vehicles_cents integer;
 v_services_cents integer;
 v_chips_cents integer;
 v_cancellation_cents integer;
 v_resume integer;
 v_total integer;
 v_new boolean:=false;
BEGIN
 IF NOT public.is_active_user(v_user) THEN
  RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501';
 END IF;
 IF p_competence IS NULL OR p_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
  RAISE EXCEPTION 'Competência inválida.' USING ERRCODE='22023';
 END IF;
 -- Serializa fechamentos simultâneos da mesma empresa.
 SELECT * INTO v_r FROM public.resellers WHERE id=p_reseller FOR UPDATE;
 IF NOT FOUND OR NOT v_r.active THEN
  RAISE EXCEPTION 'Revendedor inexistente ou inativo.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_invoice FROM public.reseller_invoices
 WHERE reseller_id=p_reseller AND competence=p_competence FOR UPDATE;
 IF FOUND THEN
  -- Não substitui/zera uma cobrança existente, paga, cancelada ou em aberto.
  RETURN jsonb_build_object(
   'invoice_id',v_invoice.id,'invoice_status',v_invoice.status,
   'total_cents',v_invoice.total_cents,'invoice_created',false,
   'existing_invoice',true,'vehicles',v_invoice.vehicles,'chips',v_invoice.chip_count,
   'due_date',v_invoice.due_date
  );
 END IF;
 SELECT * INTO v_count FROM public.reseller_vehicle_counts
 WHERE reseller_id=p_reseller AND competence=p_competence FOR UPDATE;
 IF NOT FOUND THEN
  PERFORM public.reseller_count_snapshot(p_reseller,p_competence);
  SELECT * INTO v_count FROM public.reseller_vehicle_counts
  WHERE reseller_id=p_reseller AND competence=p_competence FOR UPDATE;
  v_new:=true;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Não foi possível recuperar a contagem.'; END IF;
 IF NOT v_new THEN
  v_count:=public.refresh_open_chip_count(v_count);
  UPDATE public.reseller_vehicle_counts SET chip_count=v_count.chip_count,
   calculated_cents=v_count.calculated_cents,breakdown=v_count.breakdown
   WHERE reseller_id=p_reseller AND competence=p_competence;
 END IF;
 v_resume:=coalesce((v_count.breakdown->>'valor_reativacoes_cents')::int,0);
 v_break:=coalesce(v_count.breakdown,'{}'::jsonb);
 v_vehicles:=v_count.vehicles;
 v_chips:=v_count.chip_count;
 v_total:=v_count.calculated_cents;
 v_vehicles_cents:=coalesce((v_break->>'valor_veiculos_cents')::integer,0);
 v_services_cents:=coalesce((v_break->>'servicos_cents')::integer,0);
 v_chips_cents:=coalesce((v_break->>'valor_chips_cents')::integer,0);
 v_cancellation_cents:=coalesce((v_break->>'valor_cancelamentos_cents')::integer,0);
 IF v_total<0 OR v_vehicles_cents<0 OR v_services_cents<0 OR v_chips_cents<0 OR v_cancellation_cents<0
 OR v_vehicles_cents+v_services_cents+v_chips_cents+v_cancellation_cents+v_resume<>v_total THEN
  RAISE EXCEPTION 'A contagem salva tem valores divergentes. Verifique antes de gerar a cobrança.' USING ERRCODE='22023';
 END IF;
 v_cycle:=public.reseller_cycle(p_competence);
 INSERT INTO public.reseller_invoices(
  reseller_id,competence,vehicles,chip_count,vehicles_cents,services_cents,chips_cents,
  cancellations,cancellation_cents,reactivation_cents,total_cents,minimum_applied,breakdown,due_date,notes,created_by
 ) VALUES(
  p_reseller,p_competence,v_vehicles,v_chips,v_vehicles_cents,v_services_cents,v_chips_cents,
  coalesce((v_break->>'cancelamentos')::integer,0),v_cancellation_cents,v_resume,v_total,
  coalesce((v_break->>'minimo_aplicado')::boolean,false),v_break,(v_cycle->>'due_date')::date,
  'Cobrança interna gerada a partir da contagem fechada, sem envio ao cliente.',v_user
 ) RETURNING * INTO v_invoice;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 VALUES(v_user,'contagem_faturada_internamente','fatura',v_invoice.id,
  jsonb_build_object('reseller_id',p_reseller,'competence',p_competence,
   'snapshot_novo',v_new,'valor_cents',v_total,'status','aberta'));
 INSERT INTO public.admin_notices(title,body,scope,channels,created_by,href)
 VALUES('Nova cobrança de revendedor',
  'Competência '||p_competence||' · fatura interna de R$ '||
     to_char(v_total/100.0,'FM999999990D00')||' registrada em aberto.',
  'todos',ARRAY['web'],v_user,'/revendedores/'||p_reseller::text);
 INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
 VALUES('financeiro',NULL,'Cobrança de revendedor registrada',
   'Nova fatura interna da competência '||p_competence,
   '/revendedores/'||p_reseller::text);
 RETURN jsonb_build_object(
  'invoice_id',v_invoice.id,'invoice_status','aberta','invoice_created',true,
  'existing_invoice',false,'snapshot_created',v_new,
  'total_cents',v_total,'vehicles',v_vehicles,'chips',v_chips,'due_date',v_invoice.due_date
 );
END $function$;

CREATE OR REPLACE FUNCTION public.reseller_month_review(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  fee_row record;
 first_day date;
 next_month date;
 detail jsonb;
 bill public.reseller_invoices;
 saved public.reseller_vehicle_counts;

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

  select * into fee_row from public.reseller_fees(p_reseller,p_competence);
 if bill.id is null then saved:=public.refresh_open_chip_count(saved); end if;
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
   'reactivation',coalesce(bill.reactivation_cents,fee_row.resume),
   'cancellation',case when bill.id is not null then coalesce(bill.cancellation_cents,0)
      when saved.reseller_id is not null then coalesce((saved.breakdown->>'valor_cancelamentos_cents')::int,0) else fee_row.cancel end,
   'total',coalesce(bill.total_cents,saved.calculated_cents,(detail->>'total_cents')::bigint+fee_row.cancel+fee_row.resume),
   'report',(public.build_service_order(p_reseller,p_competence)->>'total_cents')::bigint);
end $function$;

notify pgrst,'reload schema';
