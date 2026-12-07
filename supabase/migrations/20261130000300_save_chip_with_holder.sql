-- Cadastro e vínculo em uma única transação.
CREATE FUNCTION public.save_chip_with_holder(p_data jsonb,p_duplicate_ids uuid[],p_expected uuid,p_customer uuid,p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE cid uuid; r public.chips;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 cid:=public.save_chip(p_data,p_duplicate_ids);
 SELECT * INTO r FROM public.chips WHERE id=cid FOR UPDATE;
 IF r.client_id IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'Vínculo alterado; atualize.' USING ERRCODE='40001'; END IF;
 IF p_customer IS DISTINCT FROM p_expected THEN
  PERFORM public.change_chip_holder(cid,r.revision,p_expected,p_customer,p_reason);
 END IF;
 RETURN cid;
END $$;
REVOKE ALL ON FUNCTION public.save_chip_with_holder(jsonb,uuid[],uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_chip_with_holder(jsonb,uuid[],uuid,uuid,text) TO authenticated;
