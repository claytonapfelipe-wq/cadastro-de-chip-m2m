-- Revendedores: movimentação de veículos, chips vinculados, serviços,
-- dashboards e encargos por atraso.
--
-- Base das regras (dono, 06-07/12/2026):
--   * o colaborador informa ENTRADAS e SAÍDAS de veículos; a calculadora soma
--   * a quantidade atual = base contratada + entradas - saídas
--   * chips do revendedor ficam vinculados a ele e entram na cobrança
--   * módulos e serviços adicionais são valor fixo mensal
--   * inadimplência gera multa (uma vez) e juros ao mês (proporcional ao atraso)
--   * este sistema só soma e mostra: não emite nota nem dá baixa em pagamento

-- 1. Quantidade base contratada -------------------------------------------
ALTER TABLE public.resellers
  ADD COLUMN IF NOT EXISTS base_vehicles integer NOT NULL DEFAULT 0
    CHECK (base_vehicles >= 0);

COMMENT ON COLUMN public.resellers.base_vehicles IS
  'Quantidade inicial contratada. A quantidade atual é esta mais as entradas menos as saídas.';

-- 2. Movimentação de veículos ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.reseller_vehicle_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  competence text NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  kind text NOT NULL CHECK (kind IN ('entrada', 'saida')),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  reason text,
  notes text,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.reseller_vehicle_movements IS
  'Entradas e saídas de veículos informadas pelo colaborador. A calculadora soma o líquido.';

CREATE INDEX IF NOT EXISTS reseller_movements_reseller_idx
  ON public.reseller_vehicle_movements (reseller_id, competence, created_at DESC);

ALTER TABLE public.reseller_vehicle_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reseller_movements_read ON public.reseller_vehicle_movements;
CREATE POLICY reseller_movements_read ON public.reseller_vehicle_movements
  FOR SELECT TO authenticated USING (public.is_active_user(auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.reseller_vehicle_movements FROM authenticated, anon;
GRANT SELECT ON public.reseller_vehicle_movements TO authenticated;

-- 3. Chips do revendedor --------------------------------------------------
ALTER TABLE public.chips
  ADD COLUMN IF NOT EXISTS reseller_id uuid REFERENCES public.resellers(id);

COMMENT ON COLUMN public.chips.reseller_id IS
  'Revendedor responsável pelo chip, quando o chip é dele. Independente do cliente final.';

CREATE INDEX IF NOT EXISTS chips_reseller_idx
  ON public.chips (reseller_id) WHERE reseller_id IS NOT NULL;

-- 4. Encargos por atraso --------------------------------------------------
ALTER TABLE public.resellers
  ADD COLUMN IF NOT EXISTS fine_percent numeric(5,2) NOT NULL DEFAULT 2.00
    CHECK (fine_percent >= 0 AND fine_percent <= 100),
  ADD COLUMN IF NOT EXISTS interest_percent_month numeric(5,2) NOT NULL DEFAULT 1.00
    CHECK (interest_percent_month >= 0 AND interest_percent_month <= 100);

COMMENT ON COLUMN public.resellers.fine_percent IS
  'Multa única sobre o valor em atraso, em percentual.';
COMMENT ON COLUMN public.resellers.interest_percent_month IS
  'Juros ao mês sobre o valor em atraso, proporcionais aos dias de atraso.';

-- ---------------------------------------------------------------------------
-- Quantidade atual de veículos: base + entradas - saídas.
-- Nunca fica negativa: se as saídas passarem, para em zero.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_current_vehicles(
  p_reseller uuid,
  p_competence text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_base integer;
  v_entradas integer;
  v_saidas integer;
BEGIN
  SELECT base_vehicles INTO v_base FROM public.resellers WHERE id = p_reseller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT
    coalesce(sum(quantity) FILTER (WHERE kind = 'entrada'), 0),
    coalesce(sum(quantity) FILTER (WHERE kind = 'saida'), 0)
  INTO v_entradas, v_saidas
  FROM public.reseller_vehicle_movements
  WHERE reseller_id = p_reseller
    AND (p_competence IS NULL OR competence <= p_competence);

  RETURN greatest(v_base + v_entradas - v_saidas, 0);
END $$;

COMMENT ON FUNCTION public.reseller_current_vehicles(uuid, text) IS
  'Quantidade atual de veículos: base contratada mais entradas menos saídas até a competência.';

-- ---------------------------------------------------------------------------
-- Chips do revendedor: total, ativos, cancelados e sem uso.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_chip_summary(
  p_reseller uuid,
  p_competence text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_total integer; v_ativos integer; v_cancelados integer;
  v_sem_uso integer; v_em_cancelamento integer; v_entraram integer; v_sairam integer;
BEGIN
  SELECT
    count(*),
    count(*) FILTER (WHERE status = 'ativo'),
    count(*) FILTER (WHERE status = 'cancelado'),
    count(*) FILTER (WHERE status IN ('aguardando_ativacao', 'inativo')),
    count(*) FILTER (WHERE status = 'em_cancelamento')
  INTO v_total, v_ativos, v_cancelados, v_sem_uso, v_em_cancelamento
  FROM public.chips
  WHERE reseller_id = p_reseller;

  -- Entraram e saíram no mês: pelo histórico do chip, quando houver competência.
  IF p_competence IS NOT NULL THEN
    SELECT
      count(*) FILTER (WHERE to_char(created_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = p_competence),
      count(*) FILTER (WHERE cancellation_effective_at IS NOT NULL
                         AND to_char(cancellation_effective_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = p_competence)
    INTO v_entraram, v_sairam
    FROM public.chips
    WHERE reseller_id = p_reseller;
  ELSE
    v_entraram := 0; v_sairam := 0;
  END IF;

  RETURN jsonb_build_object(
    'total', v_total,
    'ativos', v_ativos,
    'cancelados', v_cancelados,
    'sem_uso', v_sem_uso,
    'em_cancelamento', v_em_cancelamento,
    'entraram_mes', v_entraram,
    'sairam_mes', v_sairam
  );
END $$;

-- ---------------------------------------------------------------------------
-- Encargos por atraso: multa única + juros ao mês, proporcionais aos dias.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_late_charges(
  p_amount_cents integer,
  p_days_late integer,
  p_fine_percent numeric,
  p_interest_percent_month numeric
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_fine integer := 0;
  v_interest integer := 0;
BEGIN
  IF p_amount_cents < 0 OR p_days_late < 0 THEN
    RAISE EXCEPTION 'Valor e dias de atraso não podem ser negativos.' USING ERRCODE = '22023';
  END IF;

  IF p_days_late > 0 THEN
    -- Multa incide uma vez, no primeiro dia de atraso.
    v_fine := round(p_amount_cents * coalesce(p_fine_percent, 0) / 100.0);
    -- Juros simples, proporcionais: mês comercial de 30 dias.
    v_interest := round(p_amount_cents * coalesce(p_interest_percent_month, 0) / 100.0
                        * p_days_late / 30.0);
  END IF;

  RETURN jsonb_build_object(
    'amount_cents', p_amount_cents,
    'days_late', p_days_late,
    'fine_cents', v_fine,
    'interest_cents', v_interest,
    'total_cents', p_amount_cents + v_fine + v_interest
  );
END $$;

COMMENT ON FUNCTION public.reseller_late_charges(integer, integer, numeric, numeric) IS
  'Multa única mais juros simples proporcionais aos dias de atraso (mês de 30 dias).';

-- ---------------------------------------------------------------------------
-- Painel geral: resumo de todos os revendedores para os dashboards.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_comp text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_total integer; v_ativos integer;
  v_veiculos integer := 0;
  v_chips integer; v_chips_ativos integer; v_sem_uso integer;
  v_apurado integer := 0;
  v_lista jsonb := '[]'::jsonb;
  r record;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE active)
  INTO v_total, v_ativos
  FROM public.resellers;

  SELECT count(*),
         count(*) FILTER (WHERE status = 'ativo'),
         count(*) FILTER (WHERE status IN ('aguardando_ativacao', 'inativo'))
  INTO v_chips, v_chips_ativos, v_sem_uso
  FROM public.chips WHERE reseller_id IS NOT NULL;

  FOR r IN
    SELECT id, name, legal_name, trade_name, active, band_cents, minimum_cents,
           chip_unit_cents, base_vehicles
    FROM public.resellers
    ORDER BY name
  LOOP
    DECLARE
      v_veh integer := public.reseller_current_vehicles(r.id, v_comp);
      v_sub integer;
      v_chipqtd integer;
      v_valor integer;
    BEGIN
      v_sub := public.reseller_vehicles_subtotal(v_veh, r.band_cents);
      v_sub := greatest(v_sub, r.minimum_cents);

      SELECT count(*) INTO v_chipqtd
        FROM public.chips WHERE reseller_id = r.id AND status = 'ativo';

      v_valor := v_sub + (v_chipqtd * r.chip_unit_cents);
      v_veiculos := v_veiculos + v_veh;
      v_apurado := v_apurado + v_valor;

      v_lista := v_lista || jsonb_build_array(jsonb_build_object(
        'id', r.id,
        'name', coalesce(r.trade_name, r.legal_name, r.name),
        'active', r.active,
        'vehicles', v_veh,
        'chip_count', v_chipqtd,
        'amount_cents', v_valor
      ));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'competence', v_comp,
    'resellers_total', v_total,
    'resellers_active', v_ativos,
    'vehicles_total', v_veiculos,
    'chips_total', v_chips,
    'chips_active', v_chips_ativos,
    'chips_idle', v_sem_uso,
    'amount_cents', v_apurado,
    'rows', v_lista
  );
END $$;

GRANT EXECUTE ON FUNCTION public.reseller_current_vehicles(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_chip_summary(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_late_charges(integer, integer, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_dashboard() TO authenticated;

-- ---------------------------------------------------------------------------
-- Registrar entrada ou saída de veículos
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_reseller_movement(
  p_reseller uuid,
  p_competence text,
  p_kind text,
  p_quantity integer,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_antes integer;
  v_depois integer;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('entrada', 'saida') THEN
    RAISE EXCEPTION 'Informe entrada ou saída.' USING ERRCODE = '22023';
  END IF;
  IF p_competence !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Competência inválida.' USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Informe uma quantidade maior que zero.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_antes := public.reseller_current_vehicles(p_reseller, p_competence);

  INSERT INTO public.reseller_vehicle_movements
    (reseller_id, competence, kind, quantity, reason, notes, created_by)
  VALUES
    (p_reseller, p_competence, p_kind, p_quantity,
     nullif(btrim(coalesce(p_reason, '')), ''),
     nullif(btrim(coalesce(p_notes, '')), ''),
     v_user);

  v_depois := public.reseller_current_vehicles(p_reseller, p_competence);

  -- A quantidade nunca fica negativa: o cálculo já para em zero.
  RETURN v_depois;
END $$;

-- ---------------------------------------------------------------------------
-- Vincular ou desvincular chips ao revendedor
-- p_chips: lista de chips. p_vinculo: true liga, false desliga.
-- Vincula apenas o campo do revendedor; o cliente final não é alterado.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_reseller_chips(
  p_reseller uuid,
  p_chips uuid[],
  p_vinculo boolean
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_count integer;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF coalesce(array_length(p_chips, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um chip.' USING ERRCODE = '22023';
  END IF;
  IF array_length(p_chips, 1) > 500 THEN
    RAISE EXCEPTION 'Envie no máximo 500 chips por vez.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.chip_action', 'chip_vinculado', true);

  UPDATE public.chips
     SET reseller_id = CASE WHEN coalesce(p_vinculo, false) THEN p_reseller ELSE NULL END,
         updated_by = v_user,
         updated_at = now()
   WHERE id = ANY(p_chips);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- ---------------------------------------------------------------------------
-- Salvar módulos e serviços adicionais contratados
-- p_items: [{key, label, kind, quantity, unit_cents}]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_reseller_charges(
  p_reseller uuid,
  p_items jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_item jsonb;
  v_saved integer := 0;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lista de serviços inválida.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF coalesce((v_item ->> 'quantity')::integer, 0) > 0 THEN
      INSERT INTO public.reseller_charges
        (reseller_id, key, label, kind, quantity, unit_cents, active)
      VALUES (
        p_reseller,
        v_item ->> 'key',
        v_item ->> 'label',
        CASE WHEN v_item ->> 'kind' = 'modulo' THEN 'modulo' ELSE 'servico' END,
        (v_item ->> 'quantity')::integer,
        coalesce((v_item ->> 'unit_cents')::integer, 0),
        true
      )
      ON CONFLICT (reseller_id, key) DO UPDATE SET
        quantity = excluded.quantity,
        unit_cents = excluded.unit_cents,
        label = excluded.label,
        kind = excluded.kind,
        active = true,
        updated_at = now();
      v_saved := v_saved + 1;
    ELSE
      -- Quantidade zero significa que o serviço foi cancelado.
      UPDATE public.reseller_charges
         SET quantity = 0, active = false, updated_at = now()
       WHERE reseller_id = p_reseller AND key = v_item ->> 'key';
    END IF;
  END LOOP;

  RETURN v_saved;
END $$;

-- ---------------------------------------------------------------------------
-- Ficha completa do revendedor para o painel individual
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_detail(
  p_reseller uuid,
  p_competence text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_comp text := coalesce(p_competence, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'));
  r public.resellers;
  v_veh integer;
  v_entradas integer; v_saidas integer;
  v_sub integer;
  v_servicos integer;
  v_chips integer;
  v_chips_valor integer;
  v_total integer;
  v_chip_sum jsonb;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO r FROM public.resellers WHERE id = p_reseller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(sum(quantity) FILTER (WHERE kind = 'entrada'), 0),
         coalesce(sum(quantity) FILTER (WHERE kind = 'saida'), 0)
  INTO v_entradas, v_saidas
  FROM public.reseller_vehicle_movements
  WHERE reseller_id = p_reseller AND competence = v_comp;

  v_veh := public.reseller_current_vehicles(p_reseller, v_comp);
  v_sub := greatest(public.reseller_vehicles_subtotal(v_veh, r.band_cents), r.minimum_cents);

  SELECT coalesce(sum(quantity * unit_cents), 0) INTO v_servicos
    FROM public.reseller_charges
   WHERE reseller_id = p_reseller AND active;

  v_chip_sum := public.reseller_chip_summary(p_reseller, v_comp);
  v_chips := coalesce((v_chip_sum ->> 'ativos')::integer, 0);
  v_chips_valor := v_chips * r.chip_unit_cents;
  v_total := v_sub + v_servicos + v_chips_valor;

  RETURN jsonb_build_object(
    'id', r.id,
    'name', coalesce(r.trade_name, r.legal_name, r.name),
    'legal_name', r.legal_name,
    'active', r.active,
    'competence', v_comp,
    'base_vehicles', r.base_vehicles,
    'vehicles', v_veh,
    'entered_month', v_entradas,
    'left_month', v_saidas,
    'vehicles_cents', v_sub,
    'minimum_applied', public.reseller_vehicles_subtotal(v_veh, r.band_cents) < r.minimum_cents,
    'services_cents', v_servicos,
    'chips', v_chip_sum,
    'chips_cents', v_chips_valor,
    'total_cents', v_total,
    'fine_percent', r.fine_percent,
    'interest_percent_month', r.interest_percent_month
  );
END $$;

GRANT EXECUTE ON FUNCTION public.add_reseller_movement(uuid, text, text, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_reseller_chips(uuid, uuid[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_reseller_charges(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_detail(uuid, text) TO authenticated;
