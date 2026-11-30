ALTER TABLE public.chips ADD COLUMN reactivation_requested_at timestamptz, ADD COLUMN reactivation_date date;
DO $migration$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
 IF position('ELSIF a=''chip_reativado'' THEN' in d)=0 THEN RAISE EXCEPTION 'Validador inesperado'; END IF;
 d:=replace(d,'ELSIF a=''chip_reativado'' THEN','ELSIF a=''chip_reativacao_solicitada'' THEN IF OLD.status<>''cancelado'' OR NEW.status<>''reativacao_solicitada'' OR NEW.reactivation_requested_at IS NULL THEN RAISE EXCEPTION ''Solicite reativação somente de linha cancelada.'' USING ERRCODE=''22023''; END IF; ELSIF a=''chip_reativado'' THEN');
 d:=replace(d,'OLD.status <> ''cancelado'' OR NEW.status <> ''ativo''','OLD.status <> ''reativacao_solicitada'' OR NEW.status <> ''ativo''');
 EXECUTE d;
 SELECT pg_get_functiondef('public.chip_action(uuid,integer,text,date)'::regprocedure) INTO d;
 IF position('WHEN ''chip_reativado'' THEN ''ativo''::public.chip_status' in d)=0 THEN RAISE EXCEPTION 'Ação inesperada'; END IF;
 d:=replace(d,'''chip_nao_cancelado'',''chip_reativado'')','''chip_nao_cancelado'',''chip_reativacao_solicitada'',''chip_reativado'')');
 d:=replace(d,'PERFORM set_config(''app.chip_action'',p_action,true);','IF p_action=''chip_reativado'' AND (r.status<>''reativacao_solicitada'' OR p_activation_date IS NULL OR p_activation_date < (r.reactivation_requested_at AT TIME ZONE ''America/Sao_Paulo'')::date) THEN RAISE EXCEPTION ''Confirme a reativação após o pedido.'' USING ERRCODE=''22023''; END IF; PERFORM set_config(''app.chip_action'',p_action,true);');
 d:=replace(d,'WHEN ''chip_reativado'' THEN ''ativo''::public.chip_status','WHEN ''chip_reativacao_solicitada'' THEN ''reativacao_solicitada''::public.chip_status WHEN ''chip_reativado'' THEN ''ativo''::public.chip_status');
 d:=replace(d,'activation_date=CASE','reactivation_requested_at=CASE WHEN p_action=''chip_reativacao_solicitada'' THEN now() ELSE reactivation_requested_at END, reactivation_date=CASE WHEN p_action=''chip_reativado'' THEN p_activation_date WHEN p_action=''chip_reativacao_solicitada'' THEN NULL ELSE reactivation_date END, activation_date=CASE');
 EXECUTE d;
 SELECT pg_get_functiondef('public.list_chips(jsonb)'::regprocedure) INTO d;
 d:=replace(d,'''cancelado'',count(*) FILTER(WHERE status=''cancelado'')','''cancelado'',count(*) FILTER(WHERE status=''cancelado''),''reativacao_solicitada'',count(*) FILTER(WHERE status=''reativacao_solicitada'')');
 EXECUTE d;
END $migration$;
