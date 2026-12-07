-- Revendedor: separa razão social e nome fantasia.
--
-- Antes existia só `name`, que na prática guardava o nome fantasia.
-- Agora:
--   * legal_name  — razão social, como consta no CNPJ
--   * trade_name  — nome fantasia, o nome pelo qual a equipe conhece
--   * name        — passa a ser o nome de exibição na lista e nas buscas
--
-- Os revendedores já cadastrados mantêm o que tinham em `name` e recebem
-- esse mesmo valor em `trade_name`, sem perder informação.

ALTER TABLE public.resellers ADD COLUMN IF NOT EXISTS legal_name text;
ALTER TABLE public.resellers ADD COLUMN IF NOT EXISTS trade_name text;

UPDATE public.resellers
   SET trade_name = coalesce(trade_name, name)
 WHERE trade_name IS NULL;

ALTER TABLE public.resellers
  ADD CONSTRAINT resellers_legal_name_length
    CHECK (legal_name IS NULL OR length(btrim(legal_name)) BETWEEN 2 AND 150),
  ADD CONSTRAINT resellers_trade_name_length
    CHECK (trade_name IS NULL OR length(btrim(trade_name)) BETWEEN 2 AND 120);

COMMENT ON COLUMN public.resellers.legal_name IS 'Razão social, como consta no CNPJ.';
COMMENT ON COLUMN public.resellers.trade_name IS 'Nome fantasia, usado no dia a dia pela equipe.';
COMMENT ON COLUMN public.resellers.name IS 'Nome de exibição: nome fantasia quando houver, senão razão social.';

-- save_reseller passa a gravar os três campos.
-- Exigência: razão social OU nome fantasia. Se só um vier, o outro é preenchido.
CREATE OR REPLACE FUNCTION public.save_reseller(
  p_id uuid,
  p_revision integer,
  p_data jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid := p_id;
  v_bandas integer[];
  v_ativo boolean := coalesce((p_data ->> 'active')::boolean, true);
  v_legal text := nullif(btrim(coalesce(p_data ->> 'legal_name', '')), '');
  v_trade text := nullif(btrim(coalesce(p_data ->> 'trade_name', '')), '');
  v_display text;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  IF v_legal IS NULL AND v_trade IS NULL THEN
    RAISE EXCEPTION 'Informe a razão social ou o nome fantasia do revendedor.'
      USING ERRCODE = '22023';
  END IF;

  -- O nome de exibição prefere o fantasia; sem ele, usa a razão social.
  v_display := coalesce(v_trade, v_legal, nullif(btrim(coalesce(p_data ->> 'name', '')), ''));

  IF v_display IS NULL OR length(v_display) < 2 THEN
    RAISE EXCEPTION 'Nome do revendedor inválido.' USING ERRCODE = '22023';
  END IF;

  v_bandas := array(
    SELECT (jsonb_array_elements_text(p_data -> 'band_cents'))::integer
  );

  IF v_ativo AND coalesce(array_length(v_bandas, 1), 0) <> 6 THEN
    RAISE EXCEPTION 'Preencha o valor das seis faixas antes de ativar o revendedor.'
      USING ERRCODE = '22023';
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.resellers (
      name, legal_name, trade_name, document, contact_name, phone, email, notes, active,
      band_cents, minimum_cents, chip_unit_cents, created_by, updated_by
    ) VALUES (
      v_display, v_legal, v_trade,
      nullif(p_data ->> 'document', ''),
      nullif(p_data ->> 'contact_name', ''),
      nullif(p_data ->> 'phone', ''),
      nullif(p_data ->> 'email', ''),
      nullif(p_data ->> 'notes', ''),
      v_ativo,
      coalesce(v_bandas, '{}'),
      coalesce((p_data ->> 'minimum_cents')::integer, 20000),
      coalesce((p_data ->> 'chip_unit_cents')::integer, 0),
      v_user, v_user
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.resellers r SET
      name = v_display,
      legal_name = v_legal,
      trade_name = v_trade,
      document = nullif(p_data ->> 'document', ''),
      contact_name = nullif(p_data ->> 'contact_name', ''),
      phone = nullif(p_data ->> 'phone', ''),
      email = nullif(p_data ->> 'email', ''),
      notes = nullif(p_data ->> 'notes', ''),
      active = v_ativo,
      band_cents = coalesce(v_bandas, r.band_cents),
      minimum_cents = coalesce((p_data ->> 'minimum_cents')::integer, r.minimum_cents),
      chip_unit_cents = coalesce((p_data ->> 'chip_unit_cents')::integer, r.chip_unit_cents),
      revision = r.revision + 1,
      updated_by = v_user,
      updated_at = now()
    WHERE r.id = v_id
      AND r.revision = p_revision;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Revendedor alterado por outro usuário. Atualize a tela.'
        USING ERRCODE = '40001';
    END IF;
  END IF;

  RETURN v_id;
END $$;
