-- Teste transacional da etapa 2 (sucesso de CRUD, vínculos, duplicidade e auditoria).
-- Substitua __UID__ pelo id de um usuário ativo temporário. Termina com RAISE, que
-- desfaz TUDO (nenhum fornecedor/operadora/auditoria permanece). Sucesso = mensagem ETAPA2_OK.
DO $$
DECLARE u uuid := '__UID__'; s uuid; c public.carriers; v uuid; t uuid; n int; a record; ok boolean;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT id INTO v FROM public.carriers WHERE name = 'Vivo';
  SELECT id INTO t FROM public.carriers WHERE name = 'Tim';

  c := public.create_carrier('  Nova   MVNO Teste ');
  IF c.name <> 'Nova MVNO Teste' THEN RAISE EXCEPTION 'FALHA normalizacao: %', c.name; END IF;
  ok := false; BEGIN PERFORM public.create_carrier('nova mvno TESTE'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'FALHA duplicidade'; END IF;

  s := public.save_supplier(NULL, '  Fornecedor  Teste ', 'Ana', '(11) 99999-0000', 'ANA@X.COM', 'obs', ARRAY[v, c.id]);
  SELECT count(*) INTO n FROM public.supplier_carriers WHERE supplier_id = s; IF n <> 2 THEN RAISE EXCEPTION 'FALHA vinculos criacao %', n; END IF;
  EXECUTE 'RESET ROLE'; -- auditoria só é legível por admin; conferimos como dono do banco
  SELECT * INTO a FROM public.audit_log WHERE entity_id = s AND action = 'fornecedor_criado';
  IF NOT FOUND THEN RAISE EXCEPTION 'FALHA sem auditoria criacao'; END IF;
  IF a.actor_id <> u OR a.entity_type <> 'fornecedor' OR a.target_user_id IS NOT NULL OR a.before_data IS NOT NULL
     OR a.after_data->>'email' <> 'ana@x.com' OR jsonb_array_length(a.after_data->'operadoras') <> 2 THEN RAISE EXCEPTION 'FALHA auditoria criacao %', row_to_json(a); END IF;

  PERFORM set_config('role', 'authenticated', true);
  PERFORM public.save_supplier(s, 'Fornecedor Teste', 'Ana', NULL, NULL, NULL, ARRAY[t]);
  SELECT count(*) INTO n FROM public.supplier_carriers WHERE supplier_id = s AND carrier_id = t; IF n <> 1 THEN RAISE EXCEPTION 'FALHA vinculo edicao'; END IF;
  SELECT count(*) INTO n FROM public.supplier_carriers WHERE supplier_id = s; IF n <> 1 THEN RAISE EXCEPTION 'FALHA remocao vinculo'; END IF;
  EXECUTE 'RESET ROLE';
  SELECT * INTO a FROM public.audit_log WHERE entity_id = s AND action = 'fornecedor_editado';
  IF NOT FOUND THEN RAISE EXCEPTION 'FALHA sem auditoria edicao'; END IF;
  IF a.before_data->'operadoras' <> '["Nova MVNO Teste","Vivo"]'::jsonb OR a.after_data->'operadoras' <> '["Tim"]'::jsonb
    THEN RAISE EXCEPTION 'FALHA auditoria vinculos %', row_to_json(a); END IF;

  -- edicao sem mudanca nao gera auditoria
  PERFORM set_config('role', 'authenticated', true);
  PERFORM public.save_supplier(s, 'Fornecedor Teste', 'Ana', NULL, NULL, NULL, ARRAY[t]);
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.audit_log WHERE entity_id = s AND action = 'fornecedor_editado'; IF n <> 1 THEN RAISE EXCEPTION 'FALHA auditoria redundante'; END IF;

  -- atomicidade: erro na edicao nao altera nada
  PERFORM set_config('role', 'authenticated', true);
  BEGIN PERFORM public.save_supplier(s, 'Outro Nome', NULL, NULL, 'ruim', NULL, ARRAY[v]); EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF (SELECT company_name FROM public.suppliers WHERE id = s) <> 'Fornecedor Teste' THEN RAISE EXCEPTION 'FALHA atomicidade'; END IF;

  PERFORM public.set_supplier_active(s, false);
  IF (SELECT active FROM public.suppliers WHERE id = s) THEN RAISE EXCEPTION 'FALHA inativar'; END IF;
  PERFORM public.set_supplier_active(s, true);
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.audit_log WHERE entity_id = s AND action IN ('fornecedor_inativado','fornecedor_reativado') AND actor_id = u;
  IF n <> 2 THEN RAISE EXCEPTION 'FALHA auditoria status'; END IF;

  -- leitura via RLS como usuario ativo
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO n FROM public.suppliers WHERE id = s; IF n <> 1 THEN RAISE EXCEPTION 'FALHA leitura RLS'; END IF;
  -- atualizacao/exclusao direta negada
  ok := false; BEGIN UPDATE public.suppliers SET active = false WHERE id = s; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'FALHA update direto permitido'; END IF;
  ok := false; BEGIN DELETE FROM public.supplier_carriers WHERE supplier_id = s; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'FALHA delete direto permitido'; END IF;

  RAISE EXCEPTION 'ETAPA2_OK (transacao revertida)';
END $$;
