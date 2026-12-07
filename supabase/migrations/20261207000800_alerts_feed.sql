-- Central de alertas: um único feed para o sino do topo.
--
-- Decisão do dono (07/12/2026): todo alerta do sistema vai para o mesmo lugar —
-- não só o estoque dos fornecedores. Hoje entram quatro tipos:
--
--   estoque      : fornecedor com chips livres no mínimo ou abaixo
--   conferencia  : chip em cancelamento, prazo de 72h a vencer ou vencido
--   ativacao     : chip aguardando ativação com prazo vencido
--   reativacao   : chip com reativação solicitada esperando resposta
--
-- Cada alerta tem uma chave estável. Quem confirma "resolvido" grava a chave
-- junto com uma assinatura do estado do momento; o alerta fica oculto enquanto
-- a assinatura bater. Se a situação piorar (estoque cair, mínimo mudar, prazo
-- mudar), a assinatura muda e o alerta volta sozinho.

CREATE TABLE IF NOT EXISTS public.alert_acks (
  alert_key text PRIMARY KEY,
  acknowledged_by uuid NOT NULL REFERENCES public.profiles(id),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  signature jsonb NOT NULL
);

COMMENT ON TABLE public.alert_acks IS
  'Confirmacoes de alerta resolvido da central de alertas. A assinatura guarda o estado do momento: se mudar, o alerta volta.';

ALTER TABLE public.alert_acks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuario ativo le confirmacoes de alerta" ON public.alert_acks;
CREATE POLICY "Usuario ativo le confirmacoes de alerta" ON public.alert_acks
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user((SELECT auth.uid()))));

GRANT SELECT ON public.alert_acks TO authenticated;

CREATE OR REPLACE FUNCTION public.alerts_feed()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $function$
DECLARE
  v_all jsonb;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  WITH candidatos AS (
    SELECT
      'estoque:' || s.id::text AS alert_key, 'estoque' AS kind, 'critico' AS severity,
      'Estoque baixo: ' || s.company_name AS title,
      (SELECT count(*) FROM public.chips c WHERE c.supplier_id = s.id AND c.client_id IS NULL
        AND c.reseller_id IS NULL AND c.status <> 'cancelado')::int AS stock,
      s.min_stock,
      'Estoque mínimo de ' || s.min_stock || ' chips.' AS detail,
      '/fornecedores' AS href, NULL::timestamptz AS ref_at,
      jsonb_build_object('stock',(SELECT count(*) FROM public.chips c WHERE c.supplier_id = s.id
        AND c.client_id IS NULL AND c.reseller_id IS NULL AND c.status <> 'cancelado')::int,
        'min', s.min_stock) AS signature,
      jsonb_build_object('supplier_id', s.id, 'supplier_name', s.company_name) AS ctx
    FROM public.suppliers s
    WHERE s.active AND s.stock_alert_enabled
      AND (SELECT count(*) FROM public.chips c WHERE c.supplier_id = s.id
        AND c.client_id IS NULL AND c.reseller_id IS NULL AND c.status <> 'cancelado') <= s.min_stock

    UNION ALL

    SELECT 'conferencia:' || c.id::text, 'conferencia',
      CASE WHEN public.business_deadline(c.cancellation_sent_at,72) < now() THEN 'critico' ELSE 'atencao' END,
      CASE WHEN public.business_deadline(c.cancellation_sent_at,72) < now()
        THEN 'Conferência atrasada: ' ELSE 'Conferência a vencer: ' END || coalesce(c.msisdn,c.iccid),
      NULL, NULL,
      'Operadora ' || ca.name || ' · prazo de 72h para confirmar o cancelamento.',
      '/conferencias', public.business_deadline(c.cancellation_sent_at,72),
      jsonb_build_object('deadline', public.business_deadline(c.cancellation_sent_at,72)),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name)
    FROM public.chips c JOIN public.carriers ca ON ca.id=c.carrier_id
    WHERE c.status='em_cancelamento' AND c.cancellation_sent_at IS NOT NULL

    UNION ALL

    SELECT 'ativacao:' || c.id::text, 'ativacao', 'atencao',
      'Ativação vencida: ' || coalesce(c.msisdn,c.iccid), NULL, NULL,
      'Prazo de ativação era ' || to_char(coalesce(c.activation_deadline_override,c.activation_deadline),'DD/MM/YYYY') || '.',
      '/chips', (coalesce(c.activation_deadline_override,c.activation_deadline))::timestamptz,
      jsonb_build_object('deadline', coalesce(c.activation_deadline_override,c.activation_deadline)),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn)
    FROM public.chips c
    WHERE c.status='aguardando_ativacao'
      AND coalesce(c.activation_deadline_override,c.activation_deadline) < current_date

    UNION ALL

    SELECT 'reativacao:' || c.id::text, 'reativacao', 'atencao',
      'Reativação solicitada: ' || coalesce(c.msisdn,c.iccid), NULL, NULL,
      'Aguardando resposta da operadora ' || ca.name || '.',
      '/chips', c.reactivation_requested_at,
      jsonb_build_object('since', c.reactivation_requested_at),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name)
    FROM public.chips c JOIN public.carriers ca ON ca.id=c.carrier_id
    WHERE c.status='reativacao_solicitada'
  ),
  avaliado AS (
    SELECT c.*, a.acknowledged_at,
      (SELECT p.full_name FROM public.profiles p WHERE p.id=a.acknowledged_by) AS acknowledged_by_name,
      (a.alert_key IS NOT NULL AND (
         (c.kind='estoque' AND (a.signature->>'min')::int = c.min_stock
          AND c.stock >= (a.signature->>'stock')::int)
         OR (c.kind<>'estoque' AND a.signature = c.signature))) AS acknowledged
    FROM candidatos c LEFT JOIN public.alert_acks a ON a.alert_key=c.alert_key
  ),
  ativos AS (SELECT * FROM avaliado WHERE NOT coalesce(acknowledged,false))
  SELECT jsonb_build_object(
    'alerts', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,
        'acknowledged',coalesce(acknowledged,false),'acknowledged_at',acknowledged_at,
        'acknowledged_by_name',acknowledged_by_name,'context',ctx)
      ORDER BY CASE severity WHEN 'critico' THEN 0 ELSE 1 END, ref_at NULLS LAST, title) FROM ativos),'[]'::jsonb),
    'acknowledged', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,'acknowledged',true,
        'acknowledged_at',acknowledged_at,'acknowledged_by_name',acknowledged_by_name,
        'context',ctx) ORDER BY acknowledged_at DESC)
      FROM avaliado WHERE coalesce(acknowledged,false)),'[]'::jsonb),
    'counts', jsonb_build_object(
      'total',(SELECT count(*) FROM ativos),
      'critico',(SELECT count(*) FROM ativos WHERE severity='critico'),
      'estoque',(SELECT count(*) FROM ativos WHERE kind='estoque'),
      'conferencia',(SELECT count(*) FROM ativos WHERE kind='conferencia'),
      'ativacao',(SELECT count(*) FROM ativos WHERE kind='ativacao'),
      'reativacao',(SELECT count(*) FROM ativos WHERE kind='reativacao'))
  ) INTO v_all;
  RETURN v_all;
END $function$;

CREATE OR REPLACE FUNCTION public.alert_signature(p_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_kind text := split_part(p_key, ':', 1);
  v_id uuid := nullif(split_part(p_key, ':', 2), '')::uuid;
  v_sig jsonb;
BEGIN
  IF v_id IS NULL THEN RAISE EXCEPTION 'Alerta invalido.' USING ERRCODE='22023'; END IF;
  IF v_kind = 'estoque' THEN
    SELECT jsonb_build_object('stock',(SELECT count(*) FROM public.chips c
        WHERE c.supplier_id=v_id AND c.client_id IS NULL AND c.reseller_id IS NULL
          AND c.status<>'cancelado')::int,'min',s.min_stock)
      INTO v_sig FROM public.suppliers s WHERE s.id=v_id;
  ELSIF v_kind = 'conferencia' THEN
    SELECT jsonb_build_object('deadline', public.business_deadline(c.cancellation_sent_at,72))
      INTO v_sig FROM public.chips c WHERE c.id=v_id;
  ELSIF v_kind = 'ativacao' THEN
    SELECT jsonb_build_object('deadline', coalesce(c.activation_deadline_override,c.activation_deadline))
      INTO v_sig FROM public.chips c WHERE c.id=v_id;
  ELSIF v_kind = 'reativacao' THEN
    SELECT jsonb_build_object('since', c.reactivation_requested_at)
      INTO v_sig FROM public.chips c WHERE c.id=v_id;
  ELSE
    RAISE EXCEPTION 'Tipo de alerta desconhecido.' USING ERRCODE='22023';
  END IF;
  RETURN coalesce(v_sig,'{}'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.ack_alert(p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_feed jsonb;
  v_item jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';
  END IF;
  IF length(coalesce(p_key,'')) < 3 OR length(p_key) > 200 THEN
    RAISE EXCEPTION 'Alerta invalido.' USING ERRCODE='22023';
  END IF;

  v_feed := public.alerts_feed();
  SELECT e INTO v_item FROM jsonb_array_elements(v_feed->'alerts') e WHERE e->>'key' = p_key;
  IF v_item IS NULL THEN
    RAISE EXCEPTION 'Este alerta nao esta mais ativo.' USING ERRCODE='P0002';
  END IF;

  INSERT INTO public.alert_acks (alert_key, acknowledged_by, acknowledged_at, signature)
  VALUES (p_key, v_uid, now(), public.alert_signature(p_key))
  ON CONFLICT (alert_key) DO UPDATE
    SET acknowledged_by=v_uid, acknowledged_at=now(), signature=EXCLUDED.signature;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid,'alerta_resolvido','alerta',NULL,
      jsonb_build_object('key',p_key,'title',v_item->>'title','kind',v_item->>'kind'));
END $function$;

CREATE OR REPLACE FUNCTION public.unack_alert(p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';
  END IF;
  DELETE FROM public.alert_acks WHERE alert_key=p_key;
  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid,'alerta_reaberto','alerta',NULL,jsonb_build_object('key',p_key));
END $function$;

GRANT EXECUTE ON FUNCTION public.alerts_feed() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ack_alert(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unack_alert(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.alert_signature(text) TO authenticated;
