-- Faturamento do revendedor: ciclo mensal, fechamento e vencimento.
--
-- Ciclo definido pelo dono (07/12/2026):
--   * contagem de veículos e chips acontece do dia 8 ao dia 15
--   * a fatura é gerada até o dia 15
--   * o vencimento é sempre o dia 25 do mesmo mês
--
-- A contagem é manual: o colaborador lança as entradas e as saídas no período.
-- Ao gerar a fatura, os números são congelados (snapshot), para que uma
-- alteração posterior na contagem não mude o que já foi cobrado.

-- 1. Janela de contagem e vencimento ---------------------------------------
CREATE OR REPLACE FUNCTION public.reseller_cycle(p_competence text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_inicio date;
  v_fim date;
  v_venc date;
BEGIN
  IF p_competence !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Competência inválida.' USING ERRCODE = '22023';
  END IF;

  v_inicio := (p_competence || '-08')::date;
  v_fim := (p_competence || '-15')::date;
  v_venc := (p_competence || '-25')::date;

  RETURN jsonb_build_object(
    'competence', p_competence,
    'window_start', v_inicio,
    'window_end', v_fim,
    'due_date', v_venc
  );
END $$;

COMMENT ON FUNCTION public.reseller_cycle(text) IS
  'Janela de contagem (dia 8 a 15) e vencimento (dia 25) de uma competência.';

-- 2. Faturas ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reseller_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  competence text NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  vehicles integer NOT NULL CHECK (vehicles >= 0),
  chip_count integer NOT NULL CHECK (chip_count >= 0),
  vehicles_cents integer NOT NULL CHECK (vehicles_cents >= 0),
  services_cents integer NOT NULL CHECK (services_cents >= 0),
  chips_cents integer NOT NULL CHECK (chips_cents >= 0),
  total_cents integer NOT NULL CHECK (total_cents >= 0),
  minimum_applied boolean NOT NULL DEFAULT false,
  breakdown jsonb,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'aberta'
    CHECK (status IN ('aberta', 'paga', 'cancelada')),
  paid_at timestamptz,
  paid_cents integer CHECK (paid_cents IS NULL OR paid_cents >= 0),
  notes text,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Uma fatura por revendedor e mês: gerar de novo atualiza o retrato.
  CONSTRAINT reseller_invoices_unique UNIQUE (reseller_id, competence)
);

COMMENT ON TABLE public.reseller_invoices IS
  'Fatura mensal do revendedor, com os valores congelados na geração.';

CREATE INDEX IF NOT EXISTS reseller_invoices_competence_idx
  ON public.reseller_invoices (competence, status);

CREATE INDEX IF NOT EXISTS reseller_invoices_reseller_idx
  ON public.reseller_invoices (reseller_id, competence DESC);

ALTER TABLE public.reseller_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reseller_invoices_read ON public.reseller_invoices;
CREATE POLICY reseller_invoices_read ON public.reseller_invoices
  FOR SELECT TO authenticated USING (public.is_active_user(auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.reseller_invoices FROM authenticated, anon;
GRANT SELECT ON public.reseller_invoices TO authenticated;

-- 3. Gerar a fatura de um revendedor (congela os valores) ------------------
CREATE OR REPLACE FUNCTION public.generate_reseller_invoice(
  p_reseller uuid,
  p_competence text,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  r public.resellers;
  v_ciclo jsonb;
  v_veh integer;
  v_chips integer;
  v_bruto integer;
  v_veic_cents integer;
  v_serv_cents integer;
  v_chip_cents integer;
  v_total integer;
  v_id uuid;
  v_existente public.reseller_invoices;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  v_ciclo := public.reseller_cycle(p_competence);

  SELECT * INTO r FROM public.resellers WHERE id = p_reseller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Revendedor não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT r.active THEN
    RAISE EXCEPTION 'Revendedor inativo não recebe fatura.' USING ERRCODE = '22023';
  END IF;

  -- Fatira paga não é recalculada: o retrato do que foi cobrado é imutável.
  SELECT * INTO v_existente
    FROM public.reseller_invoices
   WHERE reseller_id = p_reseller AND competence = p_competence;

  IF FOUND AND v_existente.status = 'paga' THEN
    RAISE EXCEPTION 'Fatura de % já está paga e não pode ser refeita.', p_competence
      USING ERRCODE = '22023';
  END IF;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_bruto := public.reseller_vehicles_subtotal(v_veh, r.band_cents);
  v_veic_cents := greatest(v_bruto, r.minimum_cents);

  SELECT coalesce(sum(quantity * unit_cents), 0) INTO v_serv_cents
    FROM public.reseller_charges
   WHERE reseller_id = p_reseller AND active;

  SELECT count(*) INTO v_chips
    FROM public.chips
   WHERE reseller_id = p_reseller AND status = 'ativo';

  v_chip_cents := v_chips * r.chip_unit_cents;
  v_total := v_veic_cents + v_serv_cents + v_chip_cents;

  INSERT INTO public.reseller_invoices (
    reseller_id, competence, vehicles, chip_count, vehicles_cents,
    services_cents, chips_cents, total_cents, minimum_applied, breakdown,
    due_date, notes, created_by
  ) VALUES (
    p_reseller, p_competence, v_veh, v_chips, v_veic_cents,
    v_serv_cents, v_chip_cents, v_total, v_bruto < r.minimum_cents,
    jsonb_build_object(
      'band_cents', to_jsonb(r.band_cents),
      'minimum_cents', r.minimum_cents,
      'chip_unit_cents', r.chip_unit_cents,
      'vehicles_raw_cents', v_bruto
    ),
    (v_ciclo ->> 'due_date')::date,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_user
  )
  ON CONFLICT (reseller_id, competence) DO UPDATE SET
    vehicles = excluded.vehicles,
    chip_count = excluded.chip_count,
    vehicles_cents = excluded.vehicles_cents,
    services_cents = excluded.services_cents,
    chips_cents = excluded.chips_cents,
    total_cents = excluded.total_cents,
    minimum_applied = excluded.minimum_applied,
    breakdown = excluded.breakdown,
    due_date = excluded.due_date,
    notes = coalesce(excluded.notes, public.reseller_invoices.notes),
    updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;

-- 4. Fechar a competência: gera as faturas de todos os revendedores ativos -
CREATE OR REPLACE FUNCTION public.close_reseller_competence(p_competence text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_ciclo jsonb;
  v_geradas integer := 0;
  v_puladas integer := 0;
  v_total integer := 0;
  r record;
  v_id uuid;
  v_valor integer;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  v_ciclo := public.reseller_cycle(p_competence);

  FOR r IN SELECT id FROM public.resellers WHERE active ORDER BY name LOOP
    BEGIN
      v_id := public.generate_reseller_invoice(r.id, p_competence, NULL);
      SELECT total_cents INTO v_valor FROM public.reseller_invoices WHERE id = v_id;
      v_geradas := v_geradas + 1;
      v_total := v_total + coalesce(v_valor, 0);
    EXCEPTION WHEN SQLSTATE '22023' THEN
      -- Fatura já paga: preserva e segue para o próximo.
      v_puladas := v_puladas + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'competence', p_competence,
    'generated', v_geradas,
    'skipped_paid', v_puladas,
    'total_cents', v_total,
    'due_date', v_ciclo ->> 'due_date'
  );
END $$;

-- 5. Marcar fatura como paga ----------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_reseller_invoice_paid(
  p_invoice uuid,
  p_paid_cents integer DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_inv public.reseller_invoices;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv FROM public.reseller_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fatura não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF v_inv.status = 'cancelada' THEN
    RAISE EXCEPTION 'Fatura cancelada não pode ser paga.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.reseller_invoices SET
    status = 'paga',
    paid_at = now(),
    paid_cents = coalesce(p_paid_cents, v_inv.total_cents),
    notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
    updated_at = now()
  WHERE id = p_invoice
  RETURNING * INTO v_inv;

  RETURN to_jsonb(v_inv);
END $$;

-- 6. Fatura de uma competência com o atraso calculado ---------------------
CREATE OR REPLACE FUNCTION public.reseller_invoice_detail(
  p_invoice uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_inv public.reseller_invoices;
  v_dias integer := 0;
  v_encargos jsonb;
  v_r public.resellers;
BEGIN
  IF NOT public.is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv FROM public.reseller_invoices WHERE id = p_invoice;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fatura não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_r FROM public.resellers WHERE id = v_inv.reseller_id;

  -- Só conta atraso em fatura aberta e depois do vencimento.
  IF v_inv.status = 'aberta' AND v_inv.due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    v_dias := (now() AT TIME ZONE 'America/Sao_Paulo')::date - v_inv.due_date;
  END IF;

  v_encargos := public.reseller_late_charges(
    v_inv.total_cents, v_dias, v_r.fine_percent, v_r.interest_percent_month
  );

  RETURN jsonb_build_object(
    'id', v_inv.id,
    'competence', v_inv.competence,
    'vehicles', v_inv.vehicles,
    'chip_count', v_inv.chip_count,
    'vehicles_cents', v_inv.vehicles_cents,
    'services_cents', v_inv.services_cents,
    'chips_cents', v_inv.chips_cents,
    'total_cents', v_inv.total_cents,
    'minimum_applied', v_inv.minimum_applied,
    'due_date', v_inv.due_date,
    'status', v_inv.status,
    'paid_at', v_inv.paid_at,
    'paid_cents', v_inv.paid_cents,
    'notes', v_inv.notes,
    'days_late', v_dias,
    'late', v_encargos
  );
END $$;

GRANT EXECUTE ON FUNCTION public.reseller_cycle(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_reseller_invoice(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_reseller_competence(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_reseller_invoice_paid(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_invoice_detail(uuid) TO authenticated;
