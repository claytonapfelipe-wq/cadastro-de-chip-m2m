-- Enum inativo criado em 20261130000500. Preserva RPC, revisão, autoria e triggers existentes.
DO $migration$
DECLARE d text; anchor text;
BEGIN
 SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
 anchor := $old$ELSIF a='chip_ativado' THEN$old$;
 IF position(anchor in d)=0 THEN RAISE EXCEPTION 'Validador incompatível: ativação'; END IF;
 d:=replace(d,anchor,$new$ELSIF a='chip_inativado' THEN
   IF OLD.status='inativo' OR NEW.status<>'inativo' THEN
     RAISE EXCEPTION 'Linha já inativa ou situação de destino inválida.' USING ERRCODE='22023';
   END IF;
   IF NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.activation_date IS DISTINCT FROM OLD.activation_date OR NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN
     RAISE EXCEPTION 'Inativação não altera vínculo nem datas anteriores.' USING ERRCODE='22023';
   END IF;
  ELSIF a='chip_ativado' THEN$new$);
 -- Permite voltar a ativar linha inativa, sem exigir nova compra.
 anchor := $old$OLD.status <> 'aguardando_ativacao' OR NEW.status <> 'ativo'$old$;
 IF position(anchor in d)=0 THEN RAISE EXCEPTION 'Validador incompatível: retorno de inativo'; END IF;
 d:=replace(d,anchor,$new$OLD.status NOT IN ('aguardando_ativacao','inativo') OR NEW.status <> 'ativo'$new$);
 EXECUTE d;
 SELECT pg_get_functiondef('public.chip_action(uuid,integer,text,date)'::regprocedure) INTO d;
 anchor := $old$'chip_reativacao_solicitada','chip_reativado') THEN RAISE EXCEPTION 'Ação inválida.'$old$;
 IF position(anchor in d)=0 THEN RAISE EXCEPTION 'RPC incompatível: lista de ações'; END IF;
 d:=replace(d,anchor,$new$'chip_reativacao_solicitada','chip_reativado','chip_inativado') THEN RAISE EXCEPTION 'Ação inválida.'$new$);
 anchor := $old$status=CASE p_action WHEN 'chip_ativado'$old$;
 IF position(anchor in d)=0 THEN RAISE EXCEPTION 'RPC incompatível: situação'; END IF;
 d:=replace(d,anchor,$new$status=CASE p_action WHEN 'chip_inativado' THEN 'inativo'::public.chip_status WHEN 'chip_ativado'$new$);
 EXECUTE d;
 SELECT pg_get_functiondef('public.list_chips(jsonb)'::regprocedure) INTO d;
 anchor := $old$'reativacao_solicitada',count(*) FILTER(WHERE status='reativacao_solicitada')$old$;
 IF position(anchor in d)=0 THEN RAISE EXCEPTION 'Listagem incompatível: contagem'; END IF;
 d:=replace(d,anchor,anchor||$new$,'inativo',count(*) FILTER(WHERE status='inativo')$new$);
 EXECUTE d;
END $migration$;
-- chips_validate registra updated_by/updated_at e revisão; chips_audit grava
-- chip_history e audit_log com auth.uid(), situação anterior/nova e snapshots.
