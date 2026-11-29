CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, document text NOT NULL UNIQUE, email text NOT NULL, phone text NOT NULL, active boolean NOT NULL DEFAULT true, revision integer NOT NULL DEFAULT 1, created_by uuid NOT NULL, updated_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.customers TO authenticated; GRANT ALL ON public.customers TO service_role;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY customers_read ON public.customers FOR SELECT TO authenticated USING((select public.is_active_user((select auth.uid()))));
CREATE TABLE public.customer_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, customer_id uuid NOT NULL REFERENCES public.customers(id), chip_id uuid REFERENCES public.chips(id), action text NOT NULL, actor_id uuid NOT NULL, actor_name text NOT NULL, before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.customer_history TO authenticated; GRANT SELECT,INSERT ON public.customer_history TO service_role; GRANT USAGE,SELECT ON SEQUENCE public.customer_history_id_seq TO service_role;
ALTER TABLE public.customer_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_history_read ON public.customer_history FOR SELECT TO authenticated USING((select public.is_active_user((select auth.uid()))));
CREATE INDEX customer_history_customer ON public.customer_history(customer_id,created_at DESC,id DESC);
CREATE INDEX customers_name ON public.customers(name);
ALTER TABLE public.chips ADD CONSTRAINT chips_customer_fk FOREIGN KEY(client_id) REFERENCES public.customers(id);
ALTER TABLE public.chips ADD COLUMN vehicle_model text, ADD COLUMN vehicle_plate text;
CREATE INDEX chips_customer ON public.chips(client_id);
CREATE TRIGGER customers_no_delete BEFORE DELETE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.no_physical_delete();
CREATE TRIGGER customer_history_immutable BEFORE UPDATE OR DELETE ON public.customer_history FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
CREATE FUNCTION public.valid_document(v text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE d text:=regexp_replace(coalesce(v,''),'[^0-9]','','g'); n int; total int; digit int; i int; pass int; weights int[];
BEGIN
 n:=length(d); IF n NOT IN(11,14) OR d=repeat(substr(d,1,1),n) THEN RETURN false; END IF;
 FOR pass IN 1..2 LOOP total:=0;
 IF n=11 THEN FOR i IN 1..8+pass LOOP total:=total+substr(d,i,1)::int*(10+pass-i); END LOOP; digit:=(total*10)%11; IF digit=10 THEN digit:=0; END IF;
 ELSE weights:=CASE WHEN pass=1 THEN ARRAY[5,4,3,2,9,8,7,6,5,4,3,2] ELSE ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2] END; FOR i IN 1..11+pass LOOP total:=total+substr(d,i,1)::int*weights[i]; END LOOP; digit:=CASE WHEN total%11<2 THEN 0 ELSE 11-total%11 END;
 END IF;
 IF digit<>substr(d,n-2+pass,1)::int THEN RETURN false; END IF;
 END LOOP; RETURN true;
END $$;
CREATE FUNCTION public.customer_event(p_id uuid,p_chip uuid,p_action text,p_before jsonb,p_after jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE actor text;
BEGIN
 SELECT full_name||' (@'||username||')' INTO actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.customer_history(customer_id,chip_id,action,actor_id,actor_name,before_data,after_data) VALUES(p_id,p_chip,p_action,auth.uid(),actor,p_before,p_after);
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data) VALUES(auth.uid(),p_action,'cliente',p_id,p_before,p_after);
END $$;
CREATE FUNCTION public.save_customer(p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); cid uuid:=nullif(p_data->>'id','')::uuid; r public.customers; b jsonb; d text:=regexp_replace(coalesce(p_data->>'document',''),'[^0-9]','','g'); nm text:=btrim(p_data->>'name'); em text:=lower(btrim(p_data->>'email')); ph text:=regexp_replace(coalesce(p_data->>'phone',''),'[^0-9]','','g');
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE k NOT IN('id','revision','name','document','email','phone')) THEN RAISE EXCEPTION 'Campos inválidos' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_data->'document') IS DISTINCT FROM 'string' OR NOT public.valid_document(d) THEN RAISE EXCEPTION 'CPF/CNPJ inválido.' USING ERRCODE='22023'; END IF;
 IF nm IS NULL OR length(nm) NOT BETWEEN 2 AND 160 OR em IS NULL OR length(em)>254 OR em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(ph) NOT BETWEEN 8 AND 15 THEN RAISE EXCEPTION 'Nome, e-mail e telefone válidos são obrigatórios.' USING ERRCODE='22023'; END IF;
 IF cid IS NULL THEN INSERT INTO public.customers(name,document,email,phone,created_by,updated_by) VALUES(nm,d,em,ph,u,u) RETURNING * INTO r; cid:=r.id;
 ELSE SELECT * INTO r FROM public.customers WHERE id=cid FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Cliente não encontrado' USING ERRCODE='P0002'; END IF; IF r.revision IS DISTINCT FROM (p_data->>'revision')::int THEN RAISE EXCEPTION 'Cliente alterado; atualize a lista.' USING ERRCODE='40001'; END IF; b:=to_jsonb(r); UPDATE public.customers SET name=nm,document=d,email=em,phone=ph,revision=revision+1,updated_at=now(),updated_by=u WHERE id=cid RETURNING * INTO r; END IF;
 PERFORM public.customer_event(cid,NULL,CASE WHEN b IS NULL THEN 'cliente_criado' ELSE 'cliente_editado' END,b,to_jsonb(r)); RETURN cid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'CPF/CNPJ já cadastrado, inclusive em clientes inativos.' USING ERRCODE='23505';
END $$;
CREATE FUNCTION public.customer_active(p_id uuid,p_revision int,p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.customers; b jsonb;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.customers WHERE id=p_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Cliente não encontrado' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Cliente alterado; atualize a lista.' USING ERRCODE='40001'; END IF;
 IF p_active IS NULL THEN RAISE EXCEPTION 'Situação inválida' USING ERRCODE='22023'; END IF;
 IF r.active=p_active THEN RETURN; END IF; b:=to_jsonb(r);
 UPDATE public.customers SET active=p_active,revision=revision+1,updated_at=now(),updated_by=auth.uid() WHERE id=p_id RETURNING * INTO r;
 PERFORM public.customer_event(p_id,NULL,CASE WHEN p_active THEN 'cliente_reativado' ELSE 'cliente_inativado' END,b,to_jsonb(r));
END $$;
DO $rewrite$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
 IF position('IF NEW.client_id IS NOT NULL THEN' in d)=0 THEN RAISE EXCEPTION 'Validador inesperado'; END IF;
 d:=replace(d, 'IF NEW.client_id IS NOT NULL THEN RAISE EXCEPTION ''Vínculo com cliente disponível somente na etapa 4.'' USING ERRCODE=''22023''; END IF;', 'IF NEW.client_id IS NULL AND (NEW.vehicle_model IS NOT NULL OR NEW.vehicle_plate IS NOT NULL) THEN RAISE EXCEPTION ''Veículo exige cliente vinculado.'' USING ERRCODE=''22023''; END IF;');
 d:=replace(d, 'IF a=''chip_editado'' THEN', 'IF a IN (''chip_vinculado'',''chip_desvinculado'',''chip_transferido'',''veiculo_editado'') THEN IF NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION ''Vínculo não altera situação.'' USING ERRCODE=''22023''; END IF; ELSIF a=''chip_editado'' THEN');
 EXECUTE d;
END $rewrite$;
CREATE FUNCTION public.assign_chip(p_chip uuid,p_revision int,p_expected_customer uuid,p_customer uuid,p_model text DEFAULT NULL,p_plate text DEFAULT NULL,p_confirm boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.chips; b jsonb; n jsonb; action text; plate text:=nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),''); model text:=nullif(btrim(p_model),'');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.chips WHERE id=p_chip FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision OR r.client_id IS DISTINCT FROM p_expected_customer THEN RAISE EXCEPTION 'Vínculo alterado por outro usuário; atualize.' USING ERRCODE='40001'; END IF;
 IF NOT coalesce(p_confirm,false) THEN RAISE EXCEPTION 'Confirme explicitamente o vínculo ou transferência.' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.customers WHERE id IN(r.client_id,p_customer) ORDER BY id FOR UPDATE;
 IF p_customer IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customers WHERE id=p_customer AND active) THEN RAISE EXCEPTION 'Selecione cliente ativo.' USING ERRCODE='22023'; END IF;
 IF p_customer IS NOT NULL AND r.status='cancelado' THEN RAISE EXCEPTION 'Reative o chip cancelado antes de vinculá-lo.' USING ERRCODE='22023'; END IF;
 IF length(model)>120 OR (plate IS NOT NULL AND plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') THEN RAISE EXCEPTION 'Modelo muito longo ou placa inválida.' USING ERRCODE='22023'; END IF;
 action:=CASE WHEN p_customer IS NULL THEN 'chip_desvinculado' WHEN r.client_id IS NULL THEN 'chip_vinculado' WHEN r.client_id=p_customer THEN 'veiculo_editado' ELSE 'chip_transferido' END;
 b:=to_jsonb(r); PERFORM set_config('app.chip_action',action,true);
 UPDATE public.chips SET client_id=p_customer,vehicle_model=CASE WHEN p_customer IS NOT NULL THEN model END,vehicle_plate=CASE WHEN p_customer IS NOT NULL THEN plate END WHERE id=p_chip RETURNING to_jsonb(chips.*) INTO n;
 IF r.client_id IS NOT NULL THEN PERFORM public.customer_event(r.client_id,p_chip,action,b,n); END IF;
 IF p_customer IS NOT NULL AND p_customer IS DISTINCT FROM r.client_id THEN PERFORM public.customer_event(p_customer,p_chip,action,b,n); END IF;
END $$;
CREATE FUNCTION public.list_customers(p_filter jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE result jsonb; pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0))); q text:=lower(left(coalesce(p_filter->>'q',''),100)); st text:=coalesce(p_filter->>'status','todos');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 WITH f AS(SELECT c.*,(SELECT count(*) FROM public.chips ch WHERE ch.client_id=c.id) AS chip_count FROM public.customers c WHERE (q='' OR position(q in lower(c.name||' '||c.document||' '||c.email||' '||c.phone))>0) AND (st='todos' OR c.active=(st='ativos'))), p AS(SELECT * FROM f ORDER BY CASE WHEN p_filter->>'sort'='atualizado' THEN updated_at END DESC, CASE WHEN p_filter->>'sort'='nome_desc' THEN name END DESC,name,id LIMIT 25 OFFSET pg*25)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM p),'[]'::jsonb),'total',(SELECT count(*) FROM f),'pageSize',25) INTO result; RETURN result;
END $$;
REVOKE EXECUTE ON FUNCTION public.valid_document(text),public.customer_event(uuid,uuid,text,jsonb,jsonb),public.save_customer(jsonb),public.customer_active(uuid,int,boolean),public.assign_chip(uuid,int,uuid,uuid,text,text,boolean),public.list_customers(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.valid_document(text),public.save_customer(jsonb),public.customer_active(uuid,int,boolean),public.assign_chip(uuid,int,uuid,uuid,text,text,boolean),public.list_customers(jsonb) TO authenticated,service_role;