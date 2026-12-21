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
