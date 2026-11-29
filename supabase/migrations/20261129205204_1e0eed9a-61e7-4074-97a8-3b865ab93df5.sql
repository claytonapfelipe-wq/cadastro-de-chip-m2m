CREATE FUNCTION public.chip_concurrency_rollback(p_line text,p_iccid text,p_delay integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s uuid; c uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=auth.uid() AND p.active AND p.username LIKE 'etapa3sql_%' AND r.role='colaborador') THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF p_delay NOT BETWEEN 0 AND 5 THEN RAISE EXCEPTION 'Delay invalido'; END IF;
 SELECT id INTO c FROM public.carriers WHERE name='Vivo';
 s:=public.save_supplier(NULL,'Fornecedor concorrencia rollback',NULL,NULL,NULL,NULL,ARRAY[c]);
 PERFORM public.save_chip(jsonb_build_object('msisdn',p_line,'iccid',p_iccid,'supplier_id',s,'carrier_id',c,'purchase_date',(now() AT TIME ZONE 'America/Sao_Paulo')::date));
 PERFORM pg_sleep(p_delay);
 RAISE EXCEPTION 'CHIP_CONCURRENCY_ROLLBACK';
END $$;
REVOKE EXECUTE ON FUNCTION public.chip_concurrency_rollback(text,text,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.chip_concurrency_rollback(text,text,integer) TO authenticated;
COMMENT ON FUNCTION public.chip_concurrency_rollback(text,text,integer) IS 'TEMPORARY rollback-only test helper; rejects every identity except temporary etapa3sql collaborator. Removed immediately after concurrency verification.';