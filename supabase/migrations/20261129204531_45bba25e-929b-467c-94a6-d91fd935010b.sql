CREATE TYPE public.chip_status AS ENUM ('aguardando_ativacao','ativo','em_cancelamento','cancelado');
CREATE TABLE public.chips (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), msisdn text, iccid text NOT NULL UNIQUE, imei text,
 carrier_id uuid NOT NULL REFERENCES public.carriers(id), supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
 client_id uuid, purchase_date date NOT NULL, activation_date date,
 activation_deadline date GENERATED ALWAYS AS (purchase_date + 90) STORED,
 cancellation_sent_at timestamptz, cancellation_effective_at timestamptz,
 status public.chip_status NOT NULL DEFAULT 'aguardando_ativacao', notes text,
 revision integer NOT NULL DEFAULT 1, created_by uuid NOT NULL, updated_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.chips TO authenticated;
GRANT ALL ON public.chips TO service_role;
ALTER TABLE public.chips ENABLE ROW LEVEL SECURITY;
CREATE POLICY chips_active_read ON public.chips FOR SELECT TO authenticated USING ((select public.is_active_user((select auth.uid()))));
CREATE TABLE public.chip_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, chip_id uuid NOT NULL REFERENCES public.chips(id),
 action text NOT NULL, previous_status public.chip_status, new_status public.chip_status NOT NULL,
 actor_id uuid NOT NULL, actor_name text NOT NULL, before_data jsonb, after_data jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.chip_history TO authenticated;
GRANT ALL ON public.chip_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.chip_history_id_seq TO service_role;
ALTER TABLE public.chip_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY chip_history_active_read ON public.chip_history FOR SELECT TO authenticated USING ((select public.is_active_user((select auth.uid()))));
CREATE INDEX chips_status_deadline ON public.chips(status, activation_deadline);
CREATE INDEX chips_supplier ON public.chips(supplier_id);
CREATE INDEX chips_carrier ON public.chips(carrier_id);
CREATE INDEX chips_line ON public.chips(msisdn);
CREATE INDEX chips_updated ON public.chips(updated_at DESC, id);
CREATE INDEX chip_history_chip ON public.chip_history(chip_id, created_at DESC, id DESC);
CREATE FUNCTION public.normalize_iccid(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT regexp_replace(regexp_replace(btrim(coalesce(p,'')), '^[''[:space:]]+', ''), '\s', '', 'g') $$;
CREATE FUNCTION public.validate_chip() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid := auth.uid(); a text := current_setting('app.chip_action',true); today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 NEW.iccid := public.normalize_iccid(NEW.iccid);
 NEW.msisdn := nullif(regexp_replace(btrim(coalesce(NEW.msisdn,'')), '\s', '', 'g'),'');
 NEW.imei := nullif(btrim(coalesce(NEW.imei,'')),''); NEW.notes := nullif(btrim(coalesce(NEW.notes,'')),'');
 IF NEW.iccid !~ '^[0-9]{1,32}$' THEN RAISE EXCEPTION 'ICCID obrigatório: use até 32 dígitos como texto.' USING ERRCODE='22023'; END IF;
 IF length(NEW.msisdn)>32 OR length(NEW.imei)>32 OR length(NEW.notes)>2000 THEN RAISE EXCEPTION 'Linha/IMEI: máximo 32 caracteres; observações: máximo 2000.' USING ERRCODE='22023'; END IF;
 IF NEW.client_id IS NOT NULL THEN RAISE EXCEPTION 'Vínculo com cliente disponível somente na etapa 4.' USING ERRCODE='22023'; END IF;
 IF NEW.purchase_date IS NULL OR NEW.purchase_date > today OR (NEW.activation_date IS NOT NULL AND (NEW.activation_date < NEW.purchase_date OR NEW.activation_date > today)) THEN RAISE EXCEPTION 'Datas incoerentes: compra até hoje e ativação entre compra e hoje.' USING ERRCODE='22023'; END IF;
 IF NEW.status='ativo' AND NEW.activation_date IS NULL THEN RAISE EXCEPTION 'Informe a data de ativação.' USING ERRCODE='22023'; END IF;
 IF NEW.cancellation_sent_at > now() OR NEW.cancellation_effective_at > now() OR (NEW.cancellation_effective_at IS NOT NULL AND (NEW.cancellation_sent_at IS NULL OR NEW.cancellation_effective_at < NEW.cancellation_sent_at)) THEN RAISE EXCEPTION 'Datas de cancelamento incoerentes.' USING ERRCODE='22023'; END IF;
 IF TG_OP='INSERT' OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id OR NEW.carrier_id IS DISTINCT FROM OLD.carrier_id THEN
  IF NOT EXISTS (SELECT 1 FROM public.supplier_carriers sc JOIN public.suppliers s ON s.id=sc.supplier_id JOIN public.carriers c ON c.id=sc.carrier_id WHERE sc.supplier_id=NEW.supplier_id AND sc.carrier_id=NEW.carrier_id AND s.active AND c.active) THEN RAISE EXCEPTION 'Selecione fornecedor e operadora ativos com vínculo válido.' USING ERRCODE='22023'; END IF;
 END IF;
 IF TG_OP='INSERT' THEN
  IF a IS DISTINCT FROM 'chip_criado' OR NEW.status <> 'aguardando_ativacao' OR NEW.activation_date IS NOT NULL OR NEW.cancellation_sent_at IS NOT NULL OR NEW.cancellation_effective_at IS NOT NULL THEN RAISE EXCEPTION 'Cadastro inicia aguardando ativação.' USING ERRCODE='22023'; END IF;
  NEW.created_by:=u; NEW.created_at:=now(); NEW.revision:=1;
 ELSE
  IF a='chip_editado' THEN
   IF NEW.status IS DISTINCT FROM OLD.status OR NEW.activation_date IS DISTINCT FROM OLD.activation_date OR NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN RAISE EXCEPTION 'Use a ação específica para alterar a situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_ativado' THEN
   IF OLD.status <> 'aguardando_ativacao' OR NEW.status <> 'ativo' THEN RAISE EXCEPTION 'Somente chip aguardando pode ser ativado.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelamento_enviado' THEN
   IF OLD.status NOT IN ('ativo','aguardando_ativacao') OR NEW.status <> 'em_cancelamento' THEN RAISE EXCEPTION 'Chip não pode ser enviado para cancelamento nesta situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> 'cancelado' THEN RAISE EXCEPTION 'Confirme cancelamento somente em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_nao_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> OLD.status THEN RAISE EXCEPTION 'Não cancelado exige chip em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_reativado' THEN
   IF OLD.status <> 'cancelado' OR NEW.status <> 'ativo' THEN RAISE EXCEPTION 'Reative somente um chip cancelado.' USING ERRCODE='22023'; END IF;
  ELSE RAISE EXCEPTION 'Operação de chip inválida.' USING ERRCODE='22023'; END IF;
  NEW.created_by:=OLD.created_by; NEW.created_at:=OLD.created_at; NEW.revision:=OLD.revision+1;
 END IF;
 NEW.updated_by:=u; NEW.updated_at:=now(); RETURN NEW;
END $$;
CREATE FUNCTION public.audit_chip() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b jsonb; n jsonb := to_jsonb(NEW); a text := current_setting('app.chip_action',true); actor text;
BEGIN
 IF TG_OP='UPDATE' THEN b:=to_jsonb(OLD); END IF;
 SELECT full_name || ' (@' || username || ')' INTO actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.chip_history(chip_id,action,previous_status,new_status,actor_id,actor_name,before_data,after_data)
 VALUES(NEW.id,a,CASE WHEN TG_OP='UPDATE' THEN OLD.status ELSE NULL END,NEW.status,auth.uid(),actor,b,n);
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data) VALUES(auth.uid(),a,'chip',NEW.id,b,n);
 RETURN NEW;
END $$;
CREATE TRIGGER chips_validate BEFORE INSERT OR UPDATE ON public.chips FOR EACH ROW EXECUTE FUNCTION public.validate_chip();
CREATE TRIGGER chips_audit AFTER INSERT OR UPDATE ON public.chips FOR EACH ROW EXECUTE FUNCTION public.audit_chip();
CREATE TRIGGER chips_no_delete BEFORE DELETE ON public.chips FOR EACH ROW EXECUTE FUNCTION public.no_physical_delete();
CREATE TRIGGER chip_history_immutable BEFORE UPDATE OR DELETE ON public.chip_history FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
REVOKE UPDATE, DELETE ON public.chip_history FROM service_role;
CREATE FUNCTION public.save_chip(p_data jsonb, p_duplicate_ids uuid[] DEFAULT '{}') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); cid uuid:=nullif(p_data->>'id','')::uuid; old public.chips; line text:=nullif(regexp_replace(btrim(coalesce(p_data->>'msisdn','')), '\s','','g'),''); duplicates uuid[]; confirmation uuid[];
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE k NOT IN ('id','revision','msisdn','iccid','imei','carrier_id','supplier_id','purchase_date','notes')) THEN RAISE EXCEPTION 'Campos não permitidos. Use as ações de situação.' USING ERRCODE='22023'; END IF;
 IF cid IS NOT NULL THEN
  SELECT * INTO old FROM public.chips WHERE id=cid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
  IF (p_data->>'revision')::integer IS DISTINCT FROM old.revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 END IF;
 IF line IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('chip_line:' || line,0));
  SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) INTO duplicates FROM public.chips WHERE msisdn=line AND (cid IS NULL OR id<>cid);
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x),'{}'::uuid[]) INTO confirmation FROM unnest(coalesce(p_duplicate_ids,'{}'::uuid[])) x;
  IF cardinality(duplicates)>0 AND duplicates IS DISTINCT FROM confirmation THEN RAISE EXCEPTION 'Esta linha já existe. Confirme explicitamente para continuar.' USING ERRCODE='P0001', DETAIL=array_to_json(duplicates)::text; END IF;
 END IF;
 PERFORM set_config('app.chip_action',CASE WHEN cid IS NULL THEN 'chip_criado' ELSE 'chip_editado' END,true);
 IF cid IS NULL THEN
  INSERT INTO public.chips(msisdn,iccid,imei,carrier_id,supplier_id,purchase_date,notes,created_by,updated_by)
  VALUES(line,p_data->>'iccid',p_data->>'imei',(p_data->>'carrier_id')::uuid,(p_data->>'supplier_id')::uuid,(p_data->>'purchase_date')::date,p_data->>'notes',u,u) RETURNING id INTO cid;
 ELSE
  UPDATE public.chips SET msisdn=line,iccid=p_data->>'iccid',imei=p_data->>'imei',carrier_id=(p_data->>'carrier_id')::uuid,supplier_id=(p_data->>'supplier_id')::uuid,purchase_date=(p_data->>'purchase_date')::date,notes=p_data->>'notes' WHERE id=cid;
 END IF;
 RETURN cid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'ICCID já cadastrado, inclusive em chips cancelados.' USING ERRCODE='23505';
END $$;
CREATE FUNCTION public.chip_action(p_id uuid,p_revision integer,p_action text,p_activation_date date DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); r public.chips;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 IF p_action NOT IN ('chip_ativado','chip_cancelamento_enviado','chip_cancelado','chip_nao_cancelado','chip_reativado') THEN RAISE EXCEPTION 'Ação inválida.' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.chip_action',p_action,true);
 UPDATE public.chips SET
 status=CASE p_action WHEN 'chip_ativado' THEN 'ativo'::public.chip_status WHEN 'chip_reativado' THEN 'ativo'::public.chip_status WHEN 'chip_cancelamento_enviado' THEN 'em_cancelamento'::public.chip_status WHEN 'chip_cancelado' THEN 'cancelado'::public.chip_status ELSE status END,
 activation_date=CASE WHEN p_action IN ('chip_ativado','chip_reativado') THEN p_activation_date ELSE activation_date END,
 cancellation_sent_at=CASE WHEN p_action='chip_cancelamento_enviado' THEN now() ELSE cancellation_sent_at END,
 cancellation_effective_at=CASE WHEN p_action='chip_cancelado' THEN now() WHEN p_action='chip_cancelamento_enviado' THEN NULL ELSE cancellation_effective_at END
 WHERE id=p_id;
 RETURN p_id;
END $$;
CREATE FUNCTION public.list_chips(p_filter jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; result jsonb; pg integer:=greatest(0,least(100000,coalesce((p_filter->>'page')::integer,0))); q text:=left(coalesce(p_filter->>'q',''),100); st text:=coalesce(p_filter->>'status','todos'); grace text:=coalesce(p_filter->>'grace','todos'); sort text:=coalesce(p_filter->>'sort','atualizado');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 WITH filtered AS (
  SELECT c.*,s.company_name AS supplier_name,ca.name AS carrier_name FROM public.chips c JOIN public.suppliers s ON s.id=c.supplier_id JOIN public.carriers ca ON ca.id=c.carrier_id
  WHERE (st='todos' OR c.status::text=st)
  AND (q='' OR position(lower(q) in lower(coalesce(c.msisdn,'') || ' ' || c.iccid || ' ' || coalesce(c.imei,'')))>0)
  AND (nullif(p_filter->>'carrier','') IS NULL OR c.carrier_id::text=p_filter->>'carrier')
  AND (nullif(p_filter->>'supplier','') IS NULL OR c.supplier_id::text=p_filter->>'supplier')
  AND (grace='todos' OR (c.status='aguardando_ativacao' AND CASE grace WHEN 'vencida' THEN c.activation_deadline<today WHEN 'proxima' THEN c.activation_deadline BETWEEN today AND today+7 WHEN 'no_prazo' THEN c.activation_deadline>today+7 ELSE false END))
 ), page_rows AS (
  SELECT * FROM filtered ORDER BY CASE WHEN sort='linha' THEN msisdn END ASC NULLS LAST, CASE WHEN sort='iccid' THEN iccid END ASC, CASE WHEN sort='limite' THEN activation_deadline END ASC, CASE WHEN sort='compra' THEN purchase_date END DESC, CASE WHEN sort='atualizado' THEN updated_at END DESC,id LIMIT 25 OFFSET pg*25
 ) SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM page_rows p),'[]'::jsonb),'total',(SELECT count(*) FROM filtered),'page',pg,'pageSize',25,'today',today,'alertDays',7,'counts',(SELECT jsonb_build_object('total',count(*),'aguardando_ativacao',count(*) FILTER(WHERE status='aguardando_ativacao'),'ativo',count(*) FILTER(WHERE status='ativo'),'em_cancelamento',count(*) FILTER(WHERE status='em_cancelamento'),'cancelado',count(*) FILTER(WHERE status='cancelado')) FROM public.chips)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.normalize_iccid(text),public.validate_chip(),public.audit_chip(),public.save_chip(jsonb,uuid[]),public.chip_action(uuid,integer,text,date),public.list_chips(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.normalize_iccid(text),public.save_chip(jsonb,uuid[]),public.chip_action(uuid,integer,text,date),public.list_chips(jsonb) TO authenticated,service_role;