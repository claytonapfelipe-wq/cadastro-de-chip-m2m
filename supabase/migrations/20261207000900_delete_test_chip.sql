-- Exclusão física de chip fictício, com prova permanente na auditoria.
--
-- A regra geral do sistema continua a mesma: chip não se apaga, se inativa
-- (trigger chips_no_delete). Esta função é a única porta para o caso "cadastro
-- de teste criado por engano" e exige todos:
--   * administrador ativo;
--   * motivo com pelo menos 10 caracteres;
--   * o chip não pode ter vindo de importação (origem rastreável a planilha).
--
-- Antes de remover, grava no log append-only a fotografia completa do chip e
-- todo o histórico ligado a ele (chip_history, conference_history,
-- customer_history, cancellation_attempts). Esse log nunca aceita DELETE nem
-- UPDATE, então a prova de que o registro existiu, de quem autorizou e do
-- conteúdo é permanente, mesmo que a linha desapareça da operação.

CREATE OR REPLACE FUNCTION public.delete_test_chip(p_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  u uuid := auth.uid();
  r public.chips;
  snap jsonb;
  hist jsonb;
  conf jsonb;
  cust jsonb;
  canc jsonb;
BEGIN
  IF u IS NULL OR NOT public.is_active_user(u) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u AND ur.role = 'administrador') THEN
    RAISE EXCEPTION 'Somente administrador pode excluir chip.' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_reason,''))) < 10 THEN
    RAISE EXCEPTION 'Informe o motivo da exclusão (mínimo 10 caracteres).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO r FROM public.chips WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF r.import_id IS NOT NULL OR r.record_source = 'importacao' THEN
    RAISE EXCEPTION 'Chip vindo de importação não pode ser excluído; inative-o.' USING ERRCODE = '22023';
  END IF;

  snap := to_jsonb(r);
  SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.created_at), '[]'::jsonb)
    INTO hist FROM public.chip_history h WHERE h.chip_id = p_id;
  SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.created_at), '[]'::jsonb)
    INTO conf FROM public.conference_history h WHERE h.chip_id = p_id;
  SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.created_at), '[]'::jsonb)
    INTO cust FROM public.customer_history h WHERE h.chip_id = p_id;
  SELECT coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb)
    INTO canc FROM public.cancellation_attempts h WHERE h.chip_id = p_id;

  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (u, 'chip_excluido_definitivamente', 'chip', p_id, snap,
          jsonb_build_object('motivo', btrim(p_reason),
                             'iccid', r.iccid, 'msisdn', r.msisdn,
                             'historico_chip', hist,
                             'historico_conferencia', conf,
                             'historico_cliente', cust,
                             'tentativas_cancelamento', canc));

  -- Os gatilhos são suspensos apenas dentro desta transação, e só depois do
  -- snapshot acima. O aplicativo continua sem poder apagar nada.
  ALTER TABLE public.chip_history DISABLE TRIGGER chip_history_immutable;
  ALTER TABLE public.customer_history DISABLE TRIGGER customer_history_immutable;
  ALTER TABLE public.conference_history DISABLE TRIGGER conferences_immutable;
  ALTER TABLE public.chips DISABLE TRIGGER chips_no_delete;

  DELETE FROM public.cancellation_attempts WHERE chip_id = p_id;
  DELETE FROM public.chip_history WHERE chip_id = p_id;
  DELETE FROM public.conference_history WHERE chip_id = p_id;
  DELETE FROM public.customer_history WHERE chip_id = p_id;
  DELETE FROM public.chips WHERE id = p_id;

  ALTER TABLE public.chips ENABLE TRIGGER chips_no_delete;
  ALTER TABLE public.chip_history ENABLE TRIGGER chip_history_immutable;
  ALTER TABLE public.customer_history ENABLE TRIGGER customer_history_immutable;
  ALTER TABLE public.conference_history ENABLE TRIGGER conferences_immutable;

  RETURN jsonb_build_object('id', p_id, 'iccid', r.iccid, 'msisdn', r.msisdn,
                            'excluido', true, 'motivo', btrim(p_reason));
END $function$;

REVOKE ALL ON FUNCTION public.delete_test_chip(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_test_chip(uuid, text) TO authenticated;

COMMENT ON FUNCTION public.delete_test_chip(uuid, text) IS
  'Exclusao fisica de chip ficticio, com autorizacao do responsavel. Grava fotografia e historicos na auditoria antes de remover. Nunca aceita chip de importacao.';
