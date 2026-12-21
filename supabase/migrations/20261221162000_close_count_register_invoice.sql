-- Fechar contagem e registrar cobrança interna na mesma transação.
-- Usa o retrato já gravado se existir (não recalcula mês fechado).
-- Não comunica clientes, não gera boleto ou Pix. Faturas são únicas por revendedor/competência.
CREATE OR REPLACE FUNCTION public.close_reseller_count_and_register_invoice(
 p_reseller uuid,p_competence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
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
 v_break:=coalesce(v_count.breakdown,'{}'::jsonb);
 v_vehicles:=v_count.vehicles;
 v_chips:=v_count.chip_count;
 v_total:=v_count.calculated_cents;
 v_vehicles_cents:=coalesce((v_break->>'valor_veiculos_cents')::integer,0);
 v_services_cents:=coalesce((v_break->>'servicos_cents')::integer,0);
 v_chips_cents:=coalesce((v_break->>'valor_chips_cents')::integer,0);
 v_cancellation_cents:=coalesce((v_break->>'valor_cancelamentos_cents')::integer,0);
 IF v_total<0 OR v_vehicles_cents<0 OR v_services_cents<0 OR v_chips_cents<0 OR v_cancellation_cents<0
 OR v_vehicles_cents+v_services_cents+v_chips_cents+v_cancellation_cents<>v_total THEN
  RAISE EXCEPTION 'A contagem salva tem valores divergentes. Verifique antes de gerar a cobrança.' USING ERRCODE='22023';
 END IF;
 v_cycle:=public.reseller_cycle(p_competence);
 INSERT INTO public.reseller_invoices(
  reseller_id,competence,vehicles,chip_count,vehicles_cents,services_cents,chips_cents,
  cancellations,cancellation_cents,total_cents,minimum_applied,breakdown,due_date,notes,created_by
 ) VALUES(
  p_reseller,p_competence,v_vehicles,v_chips,v_vehicles_cents,v_services_cents,v_chips_cents,
  coalesce((v_break->>'cancelamentos')::integer,0),v_cancellation_cents,v_total,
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
END $body$;

REVOKE ALL ON FUNCTION public.close_reseller_count_and_register_invoice(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.close_reseller_count_and_register_invoice(uuid,text) TO authenticated;

-- Impede que botões antigos substituam o valor de fatura já registrada.
CREATE OR REPLACE FUNCTION public.generate_reseller_invoice(p_reseller uuid,p_competence text,p_notes text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE
 v_user uuid:=auth.uid();
 v_result jsonb;
 v_invoice uuid;
BEGIN
 IF NOT public.is_active_user(v_user) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF p_competence IS NULL OR p_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])
END $body$;

-- O fechamento antigo não pode mudar cobranças quitadas ou já geradas.
CREATE OR REPLACE FUNCTION public.close_reseller_invoice(p_reseller uuid,p_competence text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_result jsonb;v_id uuid;v_inv public.reseller_invoices;v_os jsonb;
BEGIN
 v_result:=public.close_reseller_count_and_register_invoice(p_reseller,p_competence);
 v_id:=(v_result->>'invoice_id')::uuid;
 SELECT * INTO v_inv FROM public.reseller_invoices WHERE id=v_id FOR UPDATE;
 v_os:=v_inv.service_order;
 IF v_os IS NULL THEN
  v_os:=public.build_service_order(p_reseller,p_competence);
  -- Uma ordem com valor diferente não pode alterar a cobrança congelada.
  IF (v_os->>'total_cents')::integer <> v_inv.total_cents THEN
   RAISE EXCEPTION 'A ordem de serviço atual difere da contagem já fechada. Revise antes de emitir.' USING ERRCODE='22023';
  END IF;
  UPDATE public.reseller_invoices SET service_order=v_os,closed_at=now(),closed_by=auth.uid(),updated_at=now()
  WHERE id=v_id AND service_order IS NULL;
 END IF;
 RETURN jsonb_build_object('ok',true,'invoice',v_id,'ordem_servico',v_os);
END $body$;
 THEN
  RAISE EXCEPTION 'Competência inválida.' USING ERRCODE='22023';
 END IF;
 v_result:=public.close_reseller_count_and_register_invoice(p_reseller,p_competence);
 v_invoice:=(v_result->>'invoice_id')::uuid;
 IF coalesce((v_result->>'invoice_created')::boolean,false)
 AND nullif(btrim(coalesce(p_notes,'')),'') IS NOT NULL THEN
  UPDATE public.reseller_invoices SET notes=left(btrim(p_notes),2000),updated_at=now()
  WHERE id=v_invoice;
 END IF;
 RETURN v_invoice;
END $body$;

-- O fechamento antigo não pode mudar cobranças quitadas ou já geradas.
CREATE OR REPLACE FUNCTION public.close_reseller_invoice(p_reseller uuid,p_competence text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_result jsonb;v_id uuid;v_inv public.reseller_invoices;v_os jsonb;
BEGIN
 v_result:=public.close_reseller_count_and_register_invoice(p_reseller,p_competence);
 v_id:=(v_result->>'invoice_id')::uuid;
 SELECT * INTO v_inv FROM public.reseller_invoices WHERE id=v_id FOR UPDATE;
 v_os:=v_inv.service_order;
 IF v_os IS NULL THEN
  v_os:=public.build_service_order(p_reseller,p_competence);
  -- Uma ordem com valor diferente não pode alterar a cobrança congelada.
  IF (v_os->>'total_cents')::integer <> v_inv.total_cents THEN
   RAISE EXCEPTION 'A ordem de serviço atual difere da contagem já fechada. Revise antes de emitir.' USING ERRCODE='22023';
  END IF;
  UPDATE public.reseller_invoices SET service_order=v_os,closed_at=now(),closed_by=auth.uid(),updated_at=now()
  WHERE id=v_id AND service_order IS NULL;
 END IF;
 RETURN jsonb_build_object('ok',true,'invoice',v_id,'ordem_servico',v_os);
END $body$;

-- Impede que a RPC antiga sobrescreva o retrato de uma competência já faturada.
CREATE OR REPLACE FUNCTION public.reseller_count_snapshot(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.resellers;
  v_veh int; v_sub int; v_serv int; v_chips int; v_chipvalor int;
  v_canc int; v_taxa int; v_total int; v_det jsonb; v_bruto int;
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

  select count(*), coalesce(sum(coalesce(cancellation_fee_cents,0)),0) into v_canc, v_taxa
    from public.chips
   where reseller_id = p_reseller
     and (status in ('cancelado','em_cancelamento','reativacao_solicitada','descartado')
          or cancellation_sent_at is not null)
     and coalesce(cancellation_sent_at, cancellation_effective_at, updated_at) >= (p_competence||'-01')::date
     and coalesce(cancellation_sent_at, cancellation_effective_at, updated_at) < ((p_competence||'-01')::date + interval '1 month');

  v_total := v_sub + v_serv + v_chipvalor + v_taxa;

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
    'cancelamentos', v_canc,
    'valor_cancelamentos_cents', v_taxa,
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

-- Baixa manual auditável e aviso exclusivamente para a equipe.
CREATE OR REPLACE FUNCTION public.mark_reseller_invoice_paid(p_invoice uuid, p_paid_cents integer DEFAULT NULL::integer, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_user uuid := auth.uid(); v_inv public.reseller_invoices;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_inv FROM public.reseller_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fatura nao encontrada.' USING ERRCODE = 'P0002'; END IF;
  IF v_inv.status = 'paga' THEN
    RAISE EXCEPTION 'Fatura já está paga; segunda baixa bloqueada.' USING ERRCODE='22023';
  END IF;
  IF v_inv.status = 'cancelada' THEN
    RAISE EXCEPTION 'Fatura cancelada nao pode ser paga.' USING ERRCODE = '22023';
  END IF;
  -- A função de fatura é de quitação integral. Parcelamentos têm baixa própria no carnê.
  IF p_paid_cents IS NOT NULL AND p_paid_cents <> v_inv.total_cents THEN
    RAISE EXCEPTION 'Fatura só pode ser marcada paga com o valor integral. Para parcelar, utilize o carnê.' USING ERRCODE='22023';
  END IF;
  UPDATE public.reseller_invoices SET
    status = 'paga', paid_at = now(),
    paid_cents = coalesce(p_paid_cents, v_inv.total_cents),
    notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
    updated_at = now()
  WHERE id = p_invoice RETURNING * INTO v_inv;
  INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data)
  VALUES(v_user,'pagamento_fatura_revendedor','fatura',v_inv.id,
    jsonb_build_object('reseller_id',v_inv.reseller_id,'competence',v_inv.competence,
      'valor_pago_cents',v_inv.paid_cents,'status','paga'));
  INSERT INTO public.admin_notices(title,body,scope,channels,created_by,href)
  VALUES('Fatura de revendedor paga',
    'Competência '||v_inv.competence||' · recebimento registrado: R$ '||
      to_char(v_inv.paid_cents/100.0,'FM999999990D00'),
    'todos',ARRAY['web'],v_user,'/revendedores/'||v_inv.reseller_id::text);
  INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
  VALUES('financeiro',NULL,'Fatura paga','Baixa da competência '||v_inv.competence,
    '/revendedores/'||v_inv.reseller_id::text);
  RETURN to_jsonb(v_inv);
END $function$

