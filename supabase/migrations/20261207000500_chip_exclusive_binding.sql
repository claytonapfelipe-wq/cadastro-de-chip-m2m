-- Vínculo exclusivo do chip: um chip, uma pessoa.
--
-- Regra do dono (07/12/2026):
--   Um chip ativado e vinculado a um cliente final OU a um revendedor não fica
--   disponível para outra pessoa. Ele só volta a ficar disponível quando é
--   desvinculado de quem está com ele.
--
-- O que muda:
--   * um chip não pode estar ao mesmo tempo com cliente e com revendedor
--   * ao vincular a um revendedor, o chip é retirado do cliente (e vice-versa)
--   * a listagem de chips disponíveis passa a mostrar apenas os livres
--   * a listagem de chips mostra com quem está cada um

-- 1. Um dono só: cliente final ou revendedor, nunca os dois ---------------
ALTER TABLE public.chips
  DROP CONSTRAINT IF EXISTS chips_single_holder;

ALTER TABLE public.chips
  ADD CONSTRAINT chips_single_holder
  CHECK (NOT (client_id IS NOT NULL AND reseller_id IS NOT NULL));

COMMENT ON CONSTRAINT chips_single_holder ON public.chips IS
  'Um chip fica com uma pessoa por vez: cliente final ou revendedor, nunca os dois.';

-- 2. Consulta de disponibilidade ------------------------------------------
CREATE OR REPLACE FUNCTION public.chip_holder_label(
  p_client uuid,
  p_reseller uuid
)
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN p_client IS NOT NULL THEN
      'Cliente: ' || coalesce((SELECT name FROM public.customers WHERE id = p_client), 'desconhecido')
    WHEN p_reseller IS NOT NULL THEN
      'Revendedor: ' || coalesce(
        (SELECT coalesce(trade_name, legal_name, name) FROM public.resellers WHERE id = p_reseller),
        'desconhecido')
    ELSE NULL
  END;
$$;

COMMENT ON FUNCTION public.chip_holder_label(uuid, uuid) IS
  'Descreve com quem o chip está: cliente final, revendedor ou ninguém.';

-- 3. Vincular chip ao revendedor respeitando a exclusividade --------------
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
  v_count integer := 0;
  v_chip public.chips;
  v_dono text;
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

  IF coalesce(p_vinculo, false) THEN
    -- Só chip livre pode ser vinculado. Chip com outra pessoa precisa ser
    -- desvinculado antes, por decisão de quem opera.
    FOR v_chip IN
      SELECT * FROM public.chips WHERE id = ANY(p_chips) ORDER BY id FOR UPDATE
    LOOP
      IF v_chip.reseller_id = p_reseller THEN
        CONTINUE;  -- já é deste revendedor
      END IF;
      IF v_chip.reseller_id IS NOT NULL THEN
        v_dono := public.chip_holder_label(NULL, v_chip.reseller_id);
        RAISE EXCEPTION 'Chip % já está com outro revendedor. Desvincule antes.', v_chip.iccid
          USING ERRCODE = '22023';
      END IF;
      IF v_chip.client_id IS NOT NULL THEN
        v_dono := public.chip_holder_label(v_chip.client_id, NULL);
        RAISE EXCEPTION 'Chip % está vinculado a um cliente (%). Desvincule antes de passar ao revendedor.',
          v_chip.iccid, coalesce(v_dono, 'cliente') USING ERRCODE = '22023';
      END IF;

      UPDATE public.chips
         SET reseller_id = p_reseller, updated_by = v_user, updated_at = now()
       WHERE id = v_chip.id;
      v_count := v_count + 1;
    END LOOP;
  ELSE
    UPDATE public.chips
       SET reseller_id = NULL, updated_by = v_user, updated_at = now()
     WHERE id = ANY(p_chips) AND reseller_id = p_reseller;
    GET DIAGNOSTICS v_count = ROW_COUNT;
  END IF;

  RETURN v_count;
END $$;

COMMENT ON FUNCTION public.set_reseller_chips(uuid, uuid[], boolean) IS
  'Vincula chip livre ao revendedor. Chip com cliente ou outro revendedor precisa ser desvinculado antes.';

-- 4. Chips disponíveis para vínculo ---------------------------------------
-- Devolve somente os livres. Os ocupados vão em lista separada, com o nome
-- de quem está com eles, para a tela poder explicar.
CREATE OR REPLACE FUNCTION public.chip_binding_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
   WHERE c.client_id IS NULL AND c.reseller_id IS NULL;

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
   WHERE c.client_id IS NOT NULL OR c.reseller_id IS NOT NULL;

  RETURN jsonb_build_object('available', v_livres, 'taken', v_ocupados);
END $$;

GRANT EXECUTE ON FUNCTION public.chip_holder_label(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chip_binding_overview() TO authenticated;

-- 5. Vínculo com cliente final também respeita a exclusividade ------------
-- Se o chip estiver com um revendedor, não pode ir direto para um cliente:
-- precisa ser desvinculado do revendedor primeiro.
DO $patch$
DECLARE d text; ancora text;
BEGIN
  SELECT pg_get_functiondef('public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean)'::regprocedure) INTO d;

  -- Âncora: logo após a checagem de revisão, antes de qualquer escrita.
  ancora := $a$IF NOT coalesce(p_confirm,false) THEN RAISE EXCEPTION 'Confirme explicitamente o vínculo ou transferência.' USING ERRCODE='22023'; END IF;$a$;

  IF position(ancora in d) = 0 THEN
    RAISE EXCEPTION 'assign_chip inesperado: confirmacao nao encontrada';
  END IF;

  d := replace(d, ancora, ancora || $b$
 IF p_customer IS NOT NULL AND r.reseller_id IS NOT NULL THEN
   RAISE EXCEPTION 'Chip está com o revendedor %. Desvincule antes de passar ao cliente.',
     coalesce((SELECT coalesce(trade_name, legal_name, name) FROM public.resellers WHERE id = r.reseller_id), 'desconhecido')
     USING ERRCODE='22023';
 END IF;$b$);

  EXECUTE d;
END $patch$;
