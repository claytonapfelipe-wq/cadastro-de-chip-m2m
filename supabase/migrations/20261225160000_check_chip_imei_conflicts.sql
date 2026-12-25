-- Consulta somente leitura de IMEI, para alertar antes de cadastrar/editar chips.
-- Não bloqueia IMEI repetido legítimo e não modifica qualquer registro.
CREATE OR REPLACE FUNCTION public.check_chip_imei_conflicts(
 p_imei text,
 p_exclude_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
 v_imei text:=lower(btrim(coalesce(p_imei,'')));
 v_unchanged boolean:=false;
 v_total integer:=0;
 v_rows jsonb:='[]'::jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_user(auth.uid()) THEN
   RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501';
 END IF;
 IF length(v_imei)>32 THEN
   RAISE EXCEPTION 'IMEI inválido: máximo 32 caracteres.' USING ERRCODE='22023';
 END IF;
 IF p_exclude_id IS NOT NULL THEN
   -- Editar sem mudar o IMEI não exige nova confirmação de conflito antigo.
   SELECT lower(btrim(coalesce(c.imei,'')))=v_imei
   INTO v_unchanged FROM public.chips c WHERE c.id=p_exclude_id;
   IF NOT FOUND THEN
     RAISE EXCEPTION 'Chip em edição não encontrado.' USING ERRCODE='P0002';
   END IF;
 END IF;
 IF v_imei<>'' THEN
   SELECT count(*) INTO v_total
   FROM public.chips c
   WHERE lower(btrim(c.imei))=v_imei
     AND (p_exclude_id IS NULL OR c.id<>p_exclude_id);
   SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.link_priority,d.iccid),'[]'::jsonb)
   INTO v_rows FROM (
     SELECT c.id,c.iccid,c.imei,c.status::text AS status,
       (c.client_id IS NOT NULL) AS vinculado_cliente,
       (c.reseller_id IS NOT NULL) AS vinculado_revendedor,
       CASE WHEN c.client_id IS NOT NULL THEN 0
            WHEN c.reseller_id IS NOT NULL THEN 1 ELSE 2 END AS link_priority
     FROM public.chips c
     WHERE lower(btrim(c.imei))=v_imei
       AND (p_exclude_id IS NULL OR c.id<>p_exclude_id)
     ORDER BY link_priority,c.iccid LIMIT 20
   ) d;
 END IF;
 RETURN jsonb_build_object('total',v_total,'unchanged',coalesce(v_unchanged,false),'rows',v_rows);
END $function$;
REVOKE ALL ON FUNCTION public.check_chip_imei_conflicts(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.check_chip_imei_conflicts(text,uuid) TO authenticated;
