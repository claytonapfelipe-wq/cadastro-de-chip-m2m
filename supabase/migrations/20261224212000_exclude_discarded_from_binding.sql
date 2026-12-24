-- Descartados nunca aparecem em seleção de vínculo, apenas no histórico.
CREATE OR REPLACE FUNCTION public.chip_binding_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_livres jsonb := '[]'::jsonb;
  v_ocupados jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn, 'status', c.status
         ) ORDER BY c.iccid), '[]'::jsonb)
    INTO v_livres
    FROM public.chips c
   WHERE c.client_id IS NULL AND c.reseller_id IS NULL AND c.status <> 'descartado';

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn, 'status', c.status,
           'holder_kind', CASE WHEN c.client_id IS NOT NULL THEN 'cliente' ELSE 'revendedor' END,
           'holder_name', coalesce(
             (SELECT cu.name FROM public.customers cu WHERE cu.id = c.client_id),
             (SELECT coalesce(r.trade_name, r.legal_name, r.name)
                FROM public.resellers r WHERE r.id = c.reseller_id),
             'desconhecido')
         ) ORDER BY c.iccid), '[]'::jsonb)
    INTO v_ocupados
    FROM public.chips c
   WHERE (c.client_id IS NOT NULL OR c.reseller_id IS NOT NULL) AND c.status <> 'descartado';

  RETURN jsonb_build_object('available', v_livres, 'taken', v_ocupados);
end $function$;
