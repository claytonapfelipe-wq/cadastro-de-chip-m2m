CREATE OR REPLACE FUNCTION public.save_chip(p_data jsonb, p_duplicate_ids uuid[] DEFAULT '{}') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); cid uuid:=nullif(p_data->>'id','')::uuid; old public.chips; line text:=nullif(regexp_replace(btrim(coalesce(p_data->>'msisdn','')), '\s','','g'),''); duplicates uuid[]; confirmation uuid[];
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data->'iccid') IS DISTINCT FROM 'string' OR (p_data ? 'msisdn' AND jsonb_typeof(p_data->'msisdn') NOT IN ('string','null')) OR (p_data ? 'imei' AND jsonb_typeof(p_data->'imei') NOT IN ('string','null')) THEN RAISE EXCEPTION 'ICCID, linha e IMEI devem ser enviados como texto, nunca número.' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE k NOT IN ('id','revision','msisdn','iccid','imei','carrier_id','supplier_id','purchase_date','notes')) THEN RAISE EXCEPTION 'Campos não permitidos. Use as ações de situação.' USING ERRCODE='22023'; END IF;
 IF cid IS NOT NULL THEN
  SELECT * INTO old FROM public.chips WHERE id=cid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
  IF (p_data->>'revision')::integer IS DISTINCT FROM old.revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 END IF;
 IF line IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('chip_line:' || line,0));
  SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) INTO duplicates FROM public.chips WHERE msisdn=line AND (cid IS NULL OR id<>cid);
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x),'{}'::uuid[]) INTO confirmation FROM unnest(coalesce(p_duplicate_ids,'{}'::uuid[])) x;
  IF cardinality(duplicates)>0 AND duplicates IS DISTINCT FROM confirmation THEN RAISE EXCEPTION 'Esta linha já existe. Confirme explicitamente para continuar.' USING ERRCODE='P0001', DETAIL=array_to_json(duplicates)::text; END IF;
 END IF;
 PERFORM set_config('app.chip_action',CASE WHEN cid IS NULL THEN 'chip_criado' ELSE 'chip_editado' END,true);
 IF cid IS NULL THEN
  INSERT INTO public.chips(msisdn,iccid,imei,carrier_id,supplier_id,purchase_date,notes,created_by,updated_by)
  VALUES(line,p_data->>'iccid',p_data->>'imei',(p_data->>'carrier_id')::uuid,(p_data->>'supplier_id')::uuid,(p_data->>'purchase_date')::date,p_data->>'notes',u,u) RETURNING id INTO cid;
 ELSE
  UPDATE public.chips SET msisdn=line,iccid=p_data->>'iccid',imei=p_data->>'imei',carrier_id=(p_data->>'carrier_id')::uuid,supplier_id=(p_data->>'supplier_id')::uuid,purchase_date=(p_data->>'purchase_date')::date,notes=p_data->>'notes' WHERE id=cid;
 END IF;
 RETURN cid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'ICCID já cadastrado, inclusive em chips cancelados.' USING ERRCODE='23505';
END $$;
CREATE OR REPLACE FUNCTION public.chip_action(p_id uuid,p_revision integer,p_action text,p_activation_date date DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); r public.chips;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('chip_ativado','chip_cancelamento_enviado','chip_cancelado','chip_nao_cancelado','chip_reativado') THEN RAISE EXCEPTION 'Ação inválida.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_reativado' AND p_activation_date < (r.cancellation_effective_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A reativação não pode ser anterior ao cancelamento efetivado.' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.chip_action',p_action,true);
 UPDATE public.chips SET
 status=CASE p_action WHEN 'chip_ativado' THEN 'ativo'::public.chip_status WHEN 'chip_reativado' THEN 'ativo'::public.chip_status WHEN 'chip_cancelamento_enviado' THEN 'em_cancelamento'::public.chip_status WHEN 'chip_cancelado' THEN 'cancelado'::public.chip_status ELSE status END,
 activation_date=CASE WHEN p_action IN ('chip_ativado','chip_reativado') THEN p_activation_date ELSE activation_date END,
 cancellation_sent_at=CASE WHEN p_action='chip_cancelamento_enviado' THEN now() ELSE cancellation_sent_at END,
 cancellation_effective_at=CASE WHEN p_action='chip_cancelado' THEN now() WHEN p_action='chip_cancelamento_enviado' THEN NULL ELSE cancellation_effective_at END
 WHERE id=p_id;
 RETURN p_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_chip(jsonb,uuid[]),public.chip_action(uuid,integer,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_chip(jsonb,uuid[]),public.chip_action(uuid,integer,text,date) TO authenticated,service_role;