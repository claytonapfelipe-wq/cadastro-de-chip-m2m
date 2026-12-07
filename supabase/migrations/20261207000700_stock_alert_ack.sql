-- Aviso de estoque baixo: confirmação de "resolvido".
--
-- Regra do dono (07/12/2026): o aviso some quando alguém confirma que aquele
-- alerta foi resolvido. Guardamos o estoque no momento da confirmação para o
-- alerta poder voltar sozinho se a situação piorar depois.
--
-- Quando o aviso volta a aparecer:
--   * o estoque cai abaixo do que estava quando foi confirmado
--   * ou alguém altera o mínimo do fornecedor
--   * ou alguém clica em "Reabrir"

CREATE TABLE IF NOT EXISTS public.supplier_stock_acks (
  supplier_id uuid PRIMARY KEY REFERENCES public.suppliers(id) ON DELETE CASCADE,
  acknowledged_by uuid NOT NULL REFERENCES public.profiles(id),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  stock_at_ack integer NOT NULL,
  min_stock_at_ack integer NOT NULL
);

COMMENT ON TABLE public.supplier_stock_acks IS
  'Ultima confirmacao de "estoque resolvido" por fornecedor. O aviso fica oculto ate a situacao piorar.';

ALTER TABLE public.supplier_stock_acks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuario ativo le confirmacoes" ON public.supplier_stock_acks;
CREATE POLICY "Usuario ativo le confirmacoes" ON public.supplier_stock_acks
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user((SELECT auth.uid()))));

GRANT SELECT ON public.supplier_stock_acks TO authenticated;

CREATE OR REPLACE FUNCTION public.ack_supplier_stock_alert(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_stock integer;
  v_min integer;
  v_name text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT s.min_stock, s.company_name INTO v_min, v_name
    FROM public.suppliers s WHERE s.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fornecedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_stock
    FROM public.chips c
   WHERE c.supplier_id = p_id
     AND c.client_id IS NULL
     AND c.reseller_id IS NULL
     AND c.status <> 'cancelado';

  INSERT INTO public.supplier_stock_acks
    (supplier_id, acknowledged_by, acknowledged_at, stock_at_ack, min_stock_at_ack)
  VALUES (p_id, v_uid, now(), v_stock, v_min)
  ON CONFLICT (supplier_id) DO UPDATE
    SET acknowledged_by = v_uid,
        acknowledged_at = now(),
        stock_at_ack = EXCLUDED.stock_at_ack,
        min_stock_at_ack = EXCLUDED.min_stock_at_ack;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid, 'alerta_estoque_resolvido', 'fornecedor', p_id,
            jsonb_build_object('company_name', v_name, 'stock', v_stock, 'min_stock', v_min));
END $function$;

CREATE OR REPLACE FUNCTION public.unack_supplier_stock_alert(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.supplier_stock_acks WHERE supplier_id = p_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id)
    VALUES (v_uid, 'alerta_estoque_reaberto', 'fornecedor', p_id);
END $function$;

CREATE OR REPLACE FUNCTION public.supplier_stock_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $function$
DECLARE
  v_rows jsonb;
  v_alerts jsonb;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  WITH base AS (
    SELECT s.id,
           s.company_name,
           s.active,
           s.stock_alert_enabled,
           s.min_stock,
           (SELECT count(*) FROM public.chips c
             WHERE c.supplier_id = s.id
               AND c.client_id IS NULL
               AND c.reseller_id IS NULL
               AND c.status <> 'cancelado')::int AS stock
      FROM public.suppliers s
  ),
  marcado AS (
    SELECT b.*,
           a.acknowledged_at,
           a.stock_at_ack,
           a.min_stock_at_ack,
           (SELECT p.full_name FROM public.profiles p WHERE p.id = a.acknowledged_by) AS acknowledged_by_name,
           (b.stock_alert_enabled AND b.active AND b.stock <= b.min_stock) AS below,
           -- A confirmacao vale enquanto a situacao nao piorar: o estoque nao
           -- caiu desde entao e o minimo nao mudou.
           (a.supplier_id IS NOT NULL
            AND b.stock >= a.stock_at_ack
            AND b.min_stock = a.min_stock_at_ack) AS acknowledged
      FROM base b
      LEFT JOIN public.supplier_stock_acks a ON a.supplier_id = b.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'company_name', m.company_name, 'active', m.active,
           'stock_alert_enabled', m.stock_alert_enabled, 'min_stock', m.min_stock,
           'stock', m.stock, 'below', m.below,
           'acknowledged', coalesce(m.acknowledged, false),
           'acknowledged_at', m.acknowledged_at,
           'acknowledged_by_name', m.acknowledged_by_name,
           'stock_at_ack', m.stock_at_ack
         ) ORDER BY m.company_name), '[]'::jsonb)
    INTO v_rows
    FROM marcado m;

  SELECT coalesce(jsonb_agg(e ORDER BY e->>'company_name'), '[]'::jsonb)
    INTO v_alerts
    FROM jsonb_array_elements(v_rows) e
   WHERE (e->>'below')::boolean AND NOT (e->>'acknowledged')::boolean;

  RETURN jsonb_build_object(
    'suppliers', v_rows,
    'alerts', v_alerts,
    'acknowledged', (SELECT coalesce(jsonb_agg(e ORDER BY e->>'company_name'), '[]'::jsonb)
                       FROM jsonb_array_elements(v_rows) e
                      WHERE (e->>'below')::boolean AND (e->>'acknowledged')::boolean)
  );
END $function$;

GRANT EXECUTE ON FUNCTION public.ack_supplier_stock_alert(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unack_supplier_stock_alert(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_stock_summary() TO authenticated;
