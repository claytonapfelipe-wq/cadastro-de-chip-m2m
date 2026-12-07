-- Operadoras: editar e inativar. Fornecedores: alerta de estoque baixo.

-- 1. OPERADORAS ------------------------------------------------------------
-- Criar já existia (create_carrier). Agora dá para renomear e inativar.
-- Exclusão física é proibida pelo trigger no_physical_delete: o histórico
-- (chips, auditoria) precisa continuar apontando para a operadora.
-- Inativar tira da lista sem apagar nada.

CREATE OR REPLACE FUNCTION public.save_carrier(p_id uuid, p_name text)
RETURNS public.carriers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  v_before jsonb;
  r public.carriers;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) < 2 OR length(v_name) > 60 THEN
    RAISE EXCEPTION 'Nome da operadora deve ter de 2 a 60 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.carriers
    WHERE public.normalize_name(name) = public.normalize_name(v_name)
      AND (p_id IS NULL OR id <> p_id)
  ) THEN
    RAISE EXCEPTION 'Já existe uma operadora com este nome.' USING ERRCODE = '23505';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.carriers (name, created_by) VALUES (v_name, v_uid) RETURNING * INTO r;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
      VALUES (v_uid, 'operadora_criada', 'operadora', r.id, jsonb_build_object('name', r.name));
  ELSE
    SELECT to_jsonb(c.*) INTO v_before FROM public.carriers c WHERE c.id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Operadora não encontrada.' USING ERRCODE = 'P0002'; END IF;
    IF v_before->>'name' = v_name THEN
      SELECT * INTO r FROM public.carriers WHERE id = p_id;
      RETURN r;
    END IF;
    UPDATE public.carriers SET name = v_name, updated_at = now() WHERE id = p_id RETURNING * INTO r;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
      VALUES (v_uid, 'operadora_editada', 'operadora', p_id, v_before,
              jsonb_build_object('name', r.name));
  END IF;

  RETURN r;
END $function$;

-- Inativar exige que nenhum chip esteja usando a operadora: assim ninguém
-- fica com um chip apontando para uma operadora que não aparece mais.
CREATE OR REPLACE FUNCTION public.set_carrier_active(p_id uuid, p_active boolean)
RETURNS public.carriers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_chips integer;
  r public.carriers;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO r FROM public.carriers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Operadora não encontrada.' USING ERRCODE = 'P0002'; END IF;
  IF r.active IS NOT DISTINCT FROM p_active THEN RETURN r; END IF;

  IF NOT coalesce(p_active, false) THEN
    SELECT count(*) INTO v_chips FROM public.chips WHERE carrier_id = p_id;
    IF v_chips > 0 THEN
      RAISE EXCEPTION 'Esta operadora está em % chip(s) e não pode ser inativada. Troque a operadora desses chips antes.', v_chips
        USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.carriers SET active = coalesce(p_active,false), updated_at = now()
   WHERE id = p_id RETURNING * INTO r;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid,
            CASE WHEN r.active THEN 'operadora_reativada' ELSE 'operadora_inativada' END,
            'operadora', p_id, jsonb_build_object('name', r.name, 'active', r.active));
  RETURN r;
END $function$;

CREATE OR REPLACE FUNCTION public.create_carrier(p_name text)
RETURNS public.carriers
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT public.save_carrier(NULL, p_name);
$function$;

GRANT EXECUTE ON FUNCTION public.save_carrier(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_carrier_active(uuid, boolean) TO authenticated;

-- 2. ALERTA DE ESTOQUE BAIXO POR FORNECEDOR --------------------------------
-- Cada fornecedor decide se quer o aviso e a partir de quantos chips livres
-- ele deve aparecer. Fornecedor sem o aviso ligado nunca gera alerta.

ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS stock_alert_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 0;

DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'suppliers_min_stock_valid') THEN
    ALTER TABLE public.suppliers
      ADD CONSTRAINT suppliers_min_stock_valid CHECK (min_stock >= 0 AND min_stock <= 100000);
  END IF;
END $c$;

COMMENT ON COLUMN public.suppliers.stock_alert_enabled IS
  'Liga o aviso de estoque baixo na entrada do sistema para este fornecedor.';
COMMENT ON COLUMN public.suppliers.min_stock IS
  'Estoque mínimo de chips livres. O aviso aparece quando o estoque fica igual ou abaixo deste número.';

CREATE OR REPLACE FUNCTION public.save_supplier_stock_alert(
  p_id uuid,
  p_enabled boolean,
  p_min_stock integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_min integer := coalesce(p_min_stock, 0);
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF v_min < 0 OR v_min > 100000 THEN
    RAISE EXCEPTION 'Estoque mínimo deve estar entre 0 e 100.000.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers WHERE id = p_id) THEN
    RAISE EXCEPTION 'Fornecedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.suppliers
     SET stock_alert_enabled = coalesce(p_enabled, false),
         min_stock = v_min,
         updated_by = v_uid
   WHERE id = p_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid, 'fornecedor_alerta_estoque', 'fornecedor', p_id,
            jsonb_build_object('stock_alert_enabled', coalesce(p_enabled,false), 'min_stock', v_min));
END $function$;

-- Estoque livre = chip do fornecedor que não está com cliente nem revendedor
-- e não foi cancelado. É o que está disponível para vender/instalar.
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
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'company_name', b.company_name, 'active', b.active,
           'stock_alert_enabled', b.stock_alert_enabled, 'min_stock', b.min_stock,
           'stock', b.stock,
           'below', (b.stock_alert_enabled AND b.active AND b.stock <= b.min_stock)
         ) ORDER BY b.company_name), '[]'::jsonb)
    INTO v_rows
    FROM base b;

  SELECT coalesce(jsonb_agg(e ORDER BY e->>'company_name'), '[]'::jsonb)
    INTO v_alerts
    FROM jsonb_array_elements(v_rows) e
   WHERE (e->>'below')::boolean;

  RETURN jsonb_build_object('suppliers', v_rows, 'alerts', v_alerts);
END $function$;

GRANT EXECUTE ON FUNCTION public.save_supplier_stock_alert(uuid, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_stock_summary() TO authenticated;
