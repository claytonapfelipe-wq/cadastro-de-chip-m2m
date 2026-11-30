-- Motivo e data do vínculo, mantendo a operação existente em uma transação.
CREATE FUNCTION public.change_chip_holder(p_chip uuid,p_revision int,p_expected_customer uuid,p_customer uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.chips;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF p_reason IS NOT NULL AND p_reason NOT IN ('venda do veículo','troca de titularidade','erro de cadastro','outro') THEN RAISE EXCEPTION 'Informe o motivo.' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM public.chips WHERE id=p_chip FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision OR r.client_id IS DISTINCT FROM p_expected_customer THEN RAISE EXCEPTION 'Vínculo alterado; atualize.' USING ERRCODE='40001'; END IF;
 IF p_customer IS NOT DISTINCT FROM r.client_id THEN RAISE EXCEPTION 'O vínculo já existe ou não há cliente vinculado.' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.holder_reason',coalesce(p_reason,''),true);
 PERFORM public.assign_chip(p_chip,p_revision,p_expected_customer,p_customer,r.vehicle_model,r.vehicle_plate,true);
 PERFORM set_config('app.holder_reason','',true);
END $$;
REVOKE ALL ON FUNCTION public.change_chip_holder(uuid,int,uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.change_chip_holder(uuid,int,uuid,uuid,text) TO authenticated;
-- Enriquecer o evento único do chip sem alterar eventos anteriores.
DO $migration$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.audit_chip()'::regprocedure) INTO d;
 IF position('SELECT full_name' in d)=0 THEN RAISE EXCEPTION 'Auditoria inesperada'; END IF;
 d:=replace(d,'SELECT full_name', 'IF a IN (''chip_vinculado'',''chip_desvinculado'',''chip_transferido'') THEN n:=n||jsonb_build_object(''motivo'',nullif(current_setting(''app.holder_reason'',true),''''),''cliente_anterior'',b->>''client_id'',''cliente_novo'',n->>''client_id''); END IF; SELECT full_name');
 EXECUTE d;
END $migration$;
