-- CarBlock | Importação de chips, etapa RPC. QA only; não aplicar em produção.
BEGIN;
-- Helpers internos não expostos via Data API. Escritas públicas usam SECURITY DEFINER
-- estritamente porque as tabelas operacionais têm RLS somente de leitura.
CREATE SCHEMA IF NOT EXISTS chip_import_private;
REVOKE ALL ON SCHEMA chip_import_private FROM PUBLIC, anon, authenticated;
CREATE FUNCTION chip_import_private.owner_lock(p_id uuid) RETURNS public.chip_imports
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE h public.chip_imports; u uuid:=auth.uid();
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.chip_imports WHERE id=p_id AND actor_id=u FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Importação indisponível' USING ERRCODE='42501'; END IF;
 RETURN h;
END $$;

-- Normalização de dados já mapeados. Datas em ISO, timestamps com offset explícito.
-- Não confiar em IDs de ator, origem, revisão ou ações fornecidos pela planilha.
CREATE FUNCTION chip_import_private.normalize_row(d jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $$
DECLARE n jsonb; s uuid; c uuid; holder uuid; k text; v text; st text;
 today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 p date; a date; dl date; rd date; cs timestamptz; ce timestamptz; rr timestamptz; lc timestamptz; val numeric;
BEGIN
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Registro inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(d) AS x(k) WHERE x.k NOT IN
 ('iccid','msisdn','imei','supplier_id','carrier_id','customer','client_id','purchase_date','activation_date','activation_deadline_override','cancellation_sent_at','cancellation_effective_at','reactivation_requested_at','reactivation_date','last_connection_at','status','notes','vehicle_model','vehicle_plate','plan_name','negotiated_value','apn')) THEN
 RAISE EXCEPTION 'Campos não permitidos' USING ERRCODE='22023'; END IF;
 FOR k,v IN SELECT j.key,j.value #>> '{}' FROM jsonb_each(d) AS j LOOP
  IF jsonb_typeof(d->k) NOT IN ('string','null') AND NOT (k='negotiated_value' AND jsonb_typeof(d->k)='number') THEN RAISE EXCEPTION 'Campos devem ser texto (exceto valor negociado)' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF jsonb_typeof(d->'iccid') IS DISTINCT FROM 'string' OR public.normalize_iccid(d->>'iccid') !~ '^[0-9]{1,32}$' THEN RAISE EXCEPTION 'ICCID obrigatório em texto' USING ERRCODE='22023'; END IF;
 s:=nullif(d->>'supplier_id','')::uuid; c:=nullif(d->>'carrier_id','')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.supplier_carriers sc JOIN public.suppliers su ON su.id=sc.supplier_id JOIN public.carriers ca ON ca.id=sc.carrier_id WHERE sc.supplier_id=s AND sc.carrier_id=c AND su.active AND ca.active) THEN
 RAISE EXCEPTION 'Fornecedor e operadora ativos com vínculo válido são obrigatórios' USING ERRCODE='22023'; END IF;
 holder:=public.resolve_import_customer(d->>'customer');
 IF nullif(d->>'client_id','') IS NOT NULL THEN
  IF holder IS NOT NULL AND holder<> (d->>'client_id')::uuid THEN RAISE EXCEPTION 'Cliente divergente' USING ERRCODE='22023'; END IF;
  holder:=(d->>'client_id')::uuid;
 END IF;
 IF holder IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customers WHERE id=holder AND active) THEN RAISE EXCEPTION 'Cliente inexistente ou inativo' USING ERRCODE='22023'; END IF;
 FOREACH k IN ARRAY ARRAY['purchase_date','activation_date','activation_deadline_override','reactivation_date'] LOOP
  v:=nullif(d->>k,''); IF v IS NOT NULL AND v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Data deve estar em ISO AAAA-MM-DD' USING ERRCODE='22023'; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['cancellation_sent_at','cancellation_effective_at','reactivation_requested_at','last_connection_at'] LOOP
  v:=nullif(d->>k,''); IF v IS NOT NULL AND v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Timestamp deve estar em ISO com fuso' USING ERRCODE='22023'; END IF;
 END LOOP;
 p:=nullif(d->>'purchase_date','')::date; a:=nullif(d->>'activation_date','')::date; dl:=nullif(d->>'activation_deadline_override','')::date; rd:=nullif(d->>'reactivation_date','')::date;
 cs:=nullif(d->>'cancellation_sent_at','')::timestamptz; ce:=nullif(d->>'cancellation_effective_at','')::timestamptz; rr:=nullif(d->>'reactivation_requested_at','')::timestamptz; lc:=nullif(d->>'last_connection_at','')::timestamptz;
 st:=coalesce(nullif(d->>'status',''),CASE WHEN a IS NULL THEN 'aguardando_ativacao' ELSE 'ativo' END);
 IF st NOT IN ('aguardando_ativacao','ativo','em_cancelamento','cancelado','reativacao_solicitada','inativo') OR p IS NULL OR p>today OR a>today OR rd>today OR cs>now() OR ce>now() OR rr>now() OR lc>now()
 OR (ce IS NOT NULL AND (cs IS NULL OR ce<cs))
 OR (rr IS NOT NULL AND (ce IS NULL OR rr<ce))
 OR (rd IS NOT NULL AND (rr IS NULL OR rd<(rr AT TIME ZONE 'America/Sao_Paulo')::date))
 OR (st='ativo' AND a IS NULL)
 OR (st='aguardando_ativacao' AND (a IS NOT NULL OR cs IS NOT NULL))
 OR (st='em_cancelamento' AND (cs IS NULL OR ce IS NOT NULL))
 OR (st='cancelado' AND (ce IS NULL OR rr IS NOT NULL))
 OR (st='reativacao_solicitada' AND (rr IS NULL OR rd IS NOT NULL))
 OR (st='ativo' AND cs IS NOT NULL AND rd IS NULL) THEN
 RAISE EXCEPTION 'Datas ou situação histórica incoerentes' USING ERRCODE='22023'; END IF;
 v:=nullif(btrim(d->>'negotiated_value'),''); IF v IS NOT NULL THEN
  IF v !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION 'Valor negociado inválido: use decimal em BRL' USING ERRCODE='22023'; END IF;
  val:=v::numeric;
 END IF;
 n:=jsonb_build_object('iccid',public.normalize_iccid(d->>'iccid'),'msisdn',nullif(public.normalize_iccid(d->>'msisdn'),''),'imei',nullif(btrim(d->>'imei'),''),
 'supplier_id',s,'carrier_id',c,'client_id',holder,'purchase_date',p,'activation_date',a,'activation_deadline_override',dl,
 'cancellation_sent_at',cs,'cancellation_effective_at',ce,'reactivation_requested_at',rr,'reactivation_date',rd,'last_connection_at',lc,'status',st,
 'notes',nullif(btrim(d->>'notes'),''),'vehicle_model',nullif(btrim(d->>'vehicle_model'),''),'vehicle_plate',nullif(upper(regexp_replace(coalesce(d->>'vehicle_plate',''),'[ -]','','g')),''),
 'plan_name',nullif(btrim(d->>'plan_name'),''),'negotiated_value',val,'apn',nullif(btrim(d->>'apn'),''));
 IF length(n->>'msisdn')>32 OR length(n->>'imei')>32 OR length(n->>'notes')>2000 OR length(n->>'vehicle_model')>120 OR length(n->>'plan_name')>150 OR length(n->>'apn')>253
 OR (n->>'vehicle_plate' IS NOT NULL AND n->>'vehicle_plate' !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$')
 OR (n->>'apn' IS NOT NULL AND n->>'apn' !~ '^[A-Za-z0-9][A-Za-z0-9.-]*$') THEN RAISE EXCEPTION 'Comprimento, placa ou APN inválida' USING ERRCODE='22023'; END IF;
 RETURN n;
END $$;

-- Permitir INSERT histórico somente na ação de importação e com origem protegida.
-- As verificações comuns do validate_chip, revisão, autoria e auditoria permanecem.
DO $patch$
DECLARE d text; a text;
BEGIN
 SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
 a:=$a$IF a IS DISTINCT FROM 'chip_criado'$a$;
 IF position(a IN d)=0 THEN RAISE EXCEPTION 'validate_chip incompatível'; END IF;
 -- Substituir apenas o guard de criação até o END IF que precede NEW.created_by.
 IF d !~ 'IF a IS DISTINCT FROM ''chip_criado''[^;]*; END IF;[[:space:]]*NEW.created_by' THEN RAISE EXCEPTION 'Guard de criação incompatível'; END IF;
 d:=regexp_replace(d,'IF a IS DISTINCT FROM ''chip_criado''([^;]*); END IF;([[:space:]]*NEW.created_by)',
 $r$IF NEW.record_source='importacao' AND a='chip_importado' THEN
   IF NEW.client_id IS NOT NULL THEN RAISE EXCEPTION 'Vínculo deve usar RPC de titularidade' USING ERRCODE='22023'; END IF;
  ELSE
   IF NEW.record_source='importacao' THEN RAISE EXCEPTION 'Ação de importação inválida' USING ERRCODE='22023'; END IF;
   IF a IS DISTINCT FROM 'chip_criado'\1; END IF;
  END IF;\2$r$);
 IF position('chip_importado' IN d)=0 THEN RAISE EXCEPTION 'Patch não aplicado'; END IF;
 EXECUTE d;
END $patch$;

CREATE FUNCTION public.create_chip_import(p_file_name text,p_file_format text,p_file_hash text,p_total_rows integer,p_column_mapping jsonb DEFAULT '{}'::jsonb,p_allow_duplicate_lines boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); v_id uuid;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF p_column_mapping IS NULL OR jsonb_typeof(p_column_mapping)<>'object' OR octet_length(p_column_mapping::text)>16000 THEN RAISE EXCEPTION 'Mapeamento inválido' USING ERRCODE='22023'; END IF;
 INSERT INTO public.chip_imports(actor_id,file_name,file_format,file_hash,total_rows,column_mapping,allow_duplicate_lines)
 VALUES(u,p_file_name,p_file_format,lower(p_file_hash),p_total_rows,p_column_mapping,coalesce(p_allow_duplicate_lines,false)) RETURNING id INTO v_id;
 RETURN v_id;
END $$;

-- Envelope: [{record_number:1,row_number:2,raw_data:{...}}].
-- Erro de envelope é reportado por posição; linha de dados inválida é mantida para prévia.
CREATE FUNCTION public.stage_chip_import_rows(p_import_id uuid,p_rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports; e jsonb; r jsonb; pos integer:=0; rn integer; rec integer; old public.chip_import_rows; report jsonb:='[]'; saved integer:=0; bad integer:=0;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF h.status<>'rascunho' THEN RAISE EXCEPTION 'Importação não está em rascunho' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 200 OR octet_length(p_rows::text)>2000000 THEN RAISE EXCEPTION 'Envie de 1 a 200 registros, até 2 MB' USING ERRCODE='22023'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  pos:=pos+1; rn:=NULL; rec:=NULL;
  BEGIN
   IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e->'raw_data') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Envelope inválido' USING ERRCODE='22023'; END IF;
   rn:=(e->>'row_number')::integer; rec:=(e->>'record_number')::integer; r:=e->'raw_data';
   IF rn IS NULL OR rn<1 OR rec IS NULL OR rec NOT BETWEEN 1 AND h.total_rows OR octet_length(r::text)>12000 THEN RAISE EXCEPTION 'Posição ou tamanho inválido' USING ERRCODE='22023'; END IF;
   -- Somente campos mapeados; não armazenar senhas/segredos nem comandos APN.
   IF EXISTS(SELECT 1 FROM jsonb_object_keys(r) AS x(k) WHERE x.k NOT IN ('iccid','msisdn','imei','supplier_id','carrier_id','customer','client_id','purchase_date','activation_date','activation_deadline_override','cancellation_sent_at','cancellation_effective_at','reactivation_requested_at','reactivation_date','last_connection_at','status','notes','vehicle_model','vehicle_plate','plan_name','negotiated_value','apn')) OR (r->>'apn' IS NOT NULL AND r->>'apn' !~ '^[A-Za-z0-9.-]*$') THEN RAISE EXCEPTION 'Campos não permitidos ou APN contém comando/credencial' USING ERRCODE='22023'; END IF;
   SELECT * INTO old FROM public.chip_import_rows WHERE import_id=p_import_id AND record_number=rec;
   IF FOUND THEN
    IF old.row_number<>rn OR old.raw_data IS DISTINCT FROM r THEN RAISE EXCEPTION 'Posição já recebida com conteúdo diferente; crie nova importação' USING ERRCODE='22023'; END IF;
   ELSE
    INSERT INTO public.chip_import_rows(import_id,row_number,record_number,raw_data) VALUES(p_import_id,rn,rec,r);
   END IF;
   saved:=saved+1; report:=report||jsonb_build_array(jsonb_build_object('position',pos,'record_number',rec,'row_number',rn,'status','recebido'));
  EXCEPTION WHEN data_exception OR integrity_constraint_violation THEN
   bad:=bad+1; report:=report||jsonb_build_array(jsonb_build_object('position',pos,'record_number',rec,'row_number',rn,'status','erro','message','Envelope, posição ou conteúdo inválido'));
  END;
 END LOOP;
 RETURN jsonb_build_object('saved',saved,'errors',bad,'results',report);
END $$;

CREATE FUNCTION public.validate_chip_import_batch(p_import_id uuid,p_batch_number integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports; r public.chip_import_rows; n jsonb; errs jsonb; warns jsonb; report jsonb:='[]'; valid integer:=0; invalid integer:=0;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF p_batch_number IS NULL OR p_batch_number NOT BETWEEN 1 AND ((h.total_rows+199)/200) THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 IF h.status NOT IN ('rascunho','validando','pronto') THEN RAISE EXCEPTION 'Prévia não editável' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM public.chip_import_rows WHERE import_id=p_import_id)<>h.total_rows THEN RAISE EXCEPTION 'Envie todas as posições antes de validar' USING ERRCODE='22023'; END IF;
 IF h.status<>'validando' THEN UPDATE public.chip_imports SET status='validando' WHERE id=p_import_id; END IF;
 FOR r IN SELECT * FROM public.chip_import_rows WHERE import_id=p_import_id AND batch_number=p_batch_number ORDER BY record_number LOOP
  n:=NULL; errs:='[]'; warns:='[]';
  BEGIN
   n:=chip_import_private.normalize_row(r.raw_data);
   IF EXISTS(SELECT 1 FROM public.chips WHERE iccid=n->>'iccid') OR EXISTS(SELECT 1 FROM public.chip_import_rows x WHERE x.import_id=p_import_id AND x.record_number<r.record_number AND public.normalize_iccid(x.raw_data->>'iccid')=n->>'iccid') THEN
    warns:=warns||jsonb_build_array('ICCID duplicado; será ignorado se confirmado na gravação');
   END IF;
   IF n->>'msisdn' IS NOT NULL AND (EXISTS(SELECT 1 FROM public.chips WHERE msisdn=n->>'msisdn') OR EXISTS(SELECT 1 FROM public.chip_import_rows x WHERE x.import_id=p_import_id AND x.record_number<r.record_number AND public.normalize_iccid(x.raw_data->>'msisdn')=n->>'msisdn')) THEN
    IF NOT h.allow_duplicate_lines THEN RAISE EXCEPTION 'MSISDN duplicado sem autorização' USING ERRCODE='22023'; END IF;
    warns:=warns||jsonb_build_array('MSISDN duplicado autorizado');
   END IF;
  EXCEPTION WHEN SQLSTATE '22023' THEN errs:=jsonb_build_array(SQLERRM);
  WHEN data_exception OR integrity_constraint_violation THEN errs:=jsonb_build_array('Formato de campo inválido');
  END;
  UPDATE public.chip_import_rows SET normalized_data=n,validation_errors=errs,validation_warnings=warns,validation_status=CASE WHEN errs='[]'::jsonb THEN 'valido' ELSE 'invalido' END WHERE id=r.id;
  IF errs='[]'::jsonb THEN valid:=valid+1; ELSE invalid:=invalid+1; END IF;
  report:=report||jsonb_build_array(jsonb_build_object('row_number',r.row_number,'record_number',r.record_number,'errors',errs,'warnings',warns));
 END LOOP;
 PERFORM public.refresh_chip_import_totals(p_import_id);
 UPDATE public.chip_imports SET status='pronto',validated_at=now() WHERE id=p_import_id AND validated_rows=total_rows;
 RETURN jsonb_build_object('valid',valid,'invalid',invalid,'results',report);
END $$;

CREATE FUNCTION public.confirm_chip_import(p_import_id uuid,p_confirm boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'Confirmação explícita obrigatória' USING ERRCODE='22023'; END IF;
 IF h.status='processando' THEN RETURN to_jsonb(h); END IF;
 IF h.status<>'pronto' OR h.validated_rows<>h.total_rows THEN RAISE EXCEPTION 'Prévia incompleta' USING ERRCODE='22023'; END IF;
 UPDATE public.chip_imports SET status='processando',confirmed_at=now(),started_at=now() WHERE id=p_import_id RETURNING * INTO h;
 RETURN to_jsonb(h);
END $$;

CREATE FUNCTION public.process_chip_import_batch(p_import_id uuid,p_batch_number integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports; r public.chip_import_rows; n jsonb; cid uuid; holder uuid; line text; outcome text; msg text; report jsonb:='[]'; result jsonb; saved integer:=0; failed integer:=0; skipped integer:=0; constraint_id text; old_action text;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF p_batch_number IS NULL OR p_batch_number NOT BETWEEN 1 AND ((h.total_rows+199)/200) THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 SELECT b.result INTO result FROM public.import_batches b WHERE b.import_id=p_import_id AND b.batch_number=p_batch_number;
 IF FOUND THEN RETURN result; END IF;
 IF h.status<>'processando' THEN RAISE EXCEPTION 'Confirme a importação antes de processar' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.chip_import_rows WHERE import_id=p_import_id AND batch_number<p_batch_number AND status='pendente') THEN RAISE EXCEPTION 'Processe os lotes em ordem' USING ERRCODE='22023'; END IF;
 -- Travas MSISDN em ordem estável, mesmo namespace do save_chip.
 FOR line IN SELECT DISTINCT x.normalized_data->>'msisdn' FROM public.chip_import_rows x WHERE x.import_id=p_import_id AND x.batch_number=p_batch_number AND x.validation_status='valido' AND x.normalized_data->>'msisdn' IS NOT NULL ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('chip_line:'||line,0));
 END LOOP;
 old_action:=coalesce(current_setting('app.chip_action',true),'');
 FOR r IN SELECT * FROM public.chip_import_rows WHERE import_id=p_import_id AND batch_number=p_batch_number ORDER BY record_number LOOP
  cid:=NULL; msg:=NULL; outcome:='erro';
  BEGIN
   IF r.validation_status<>'valido' THEN msg:=coalesce(r.validation_errors->>0,'Validação inválida');
   ELSE
    -- Revalidar original e impedir troca silenciosa de titular na resolução por nome.
    n:=chip_import_private.normalize_row(r.raw_data);
    IF n IS DISTINCT FROM r.normalized_data THEN RAISE EXCEPTION 'Dados resolvidos mudaram após a prévia' USING ERRCODE='22023'; END IF;
    IF EXISTS(SELECT 1 FROM public.chips WHERE iccid=n->>'iccid') THEN outcome:='duplicado'; msg:='ICCID já cadastrado';
    ELSIF NOT h.allow_duplicate_lines AND n->>'msisdn' IS NOT NULL AND EXISTS(SELECT 1 FROM public.chips WHERE msisdn=n->>'msisdn') THEN
     RAISE EXCEPTION 'MSISDN duplicado sem autorização' USING ERRCODE='22023';
    ELSE
     holder:=(n->>'client_id')::uuid;
     PERFORM set_config('app.chip_action','chip_importado',true);
     INSERT INTO public.chips(iccid,msisdn,imei,supplier_id,carrier_id,purchase_date,activation_date,activation_deadline_override,cancellation_sent_at,cancellation_effective_at,reactivation_requested_at,reactivation_date,last_connection_at,status,notes,vehicle_model,vehicle_plate,plan_name,negotiated_value,apn,record_source,import_id,import_row_number,created_by,updated_by)
     VALUES(n->>'iccid',n->>'msisdn',n->>'imei',(n->>'supplier_id')::uuid,(n->>'carrier_id')::uuid,(n->>'purchase_date')::date,(n->>'activation_date')::date,(n->>'activation_deadline_override')::date,(n->>'cancellation_sent_at')::timestamptz,(n->>'cancellation_effective_at')::timestamptz,(n->>'reactivation_requested_at')::timestamptz,(n->>'reactivation_date')::date,(n->>'last_connection_at')::timestamptz,(n->>'status')::public.chip_status,n->>'notes',n->>'vehicle_model',n->>'vehicle_plate',n->>'plan_name',(n->>'negotiated_value')::numeric,n->>'apn','importacao',p_import_id,r.row_number,h.actor_id,h.actor_id) RETURNING id INTO cid;
     IF holder IS NOT NULL THEN PERFORM public.change_chip_holder(cid,(SELECT revision FROM public.chips WHERE id=cid),NULL,holder,'outro'); END IF;
     outcome:='importado';
    END IF;
   END IF;
  EXCEPTION WHEN unique_violation THEN
   GET STACKED DIAGNOSTICS constraint_id=CONSTRAINT_NAME;
   cid:=NULL;
   IF constraint_id='chips_iccid_key' THEN outcome:='duplicado'; msg:='ICCID já cadastrado'; ELSE RAISE; END IF;
  WHEN SQLSTATE '22023' OR SQLSTATE 'P0001' THEN cid:=NULL; outcome:='erro'; msg:=SQLERRM;
  WHEN data_exception OR foreign_key_violation OR check_violation OR not_null_violation THEN cid:=NULL; outcome:='erro'; msg:='Dados inválidos ou referência indisponível';
  END;
  PERFORM set_config('app.chip_action',old_action,true);
  UPDATE public.chip_import_rows SET status=outcome,chip_id=cid,processing_error=msg,processed_at=now() WHERE id=r.id;
  IF outcome='importado' THEN saved:=saved+1; ELSIF outcome='duplicado' THEN skipped:=skipped+1; ELSE failed:=failed+1; END IF;
  report:=report||jsonb_build_array(jsonb_build_object('record',r.record_number,'row_number',r.row_number,'status',outcome,'message',msg,'chip_id',cid));
 END LOOP;
 result:=jsonb_build_object('import_id',p_import_id,'batch_number',p_batch_number,'saved',saved,'duplicates',skipped,'errors',failed,'results',report);
 INSERT INTO public.import_batches(id,actor_id,file_name,result,request_hash,import_id,batch_number)
 VALUES(gen_random_uuid(),h.actor_id,h.file_name,result,md5(h.file_hash||':'||p_import_id::text||':'||p_batch_number::text),p_import_id,p_batch_number);
 PERFORM public.refresh_chip_import_totals(p_import_id);
 RETURN result;
END $$;

-- Leitura sob RLS: proprietário ou administrador ativo, sem escrita privilegiada.
CREATE FUNCTION public.get_chip_import_progress(p_import_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE h public.chip_imports; staged integer; batches integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.chip_imports WHERE id=p_import_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Importação indisponível' USING ERRCODE='42501'; END IF;
 SELECT count(*) INTO staged FROM public.chip_import_rows WHERE import_id=p_import_id;
 SELECT count(*) INTO batches FROM public.import_batches WHERE import_id=p_import_id;
 RETURN to_jsonb(h)||jsonb_build_object('staged_rows',staged,'completed_batches',batches,'total_batches',(h.total_rows+199)/200,'percent',round(100.0*h.processed_rows/h.total_rows,2));
END $$;

CREATE FUNCTION public.finish_chip_import(p_import_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF h.status IN ('concluido','concluido_com_erros') THEN RETURN to_jsonb(h); END IF;
 IF h.status<>'processando' THEN RAISE EXCEPTION 'Importação não confirmada' USING ERRCODE='22023'; END IF;
 PERFORM public.refresh_chip_import_totals(p_import_id);
 SELECT * INTO h FROM public.chip_imports WHERE id=p_import_id;
 IF h.processed_rows<>h.total_rows OR (SELECT count(*) FROM public.import_batches WHERE import_id=p_import_id)<>((h.total_rows+199)/200) THEN RAISE EXCEPTION 'Lotes pendentes' USING ERRCODE='22023'; END IF;
 UPDATE public.chip_imports SET status=CASE WHEN h.success_rows=h.total_rows THEN 'concluido' ELSE 'concluido_com_erros' END,finished_at=now() WHERE id=p_import_id RETURNING * INTO h;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data) VALUES(h.actor_id,'chips_importados','importacao',p_import_id,to_jsonb(h)-'column_mapping');
 RETURN to_jsonb(h);
END $$;

CREATE FUNCTION public.cancel_chip_import(p_import_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.chip_imports;
BEGIN
 h:=chip_import_private.owner_lock(p_import_id);
 IF h.status='cancelado' THEN RETURN to_jsonb(h); END IF;
 IF h.status NOT IN ('rascunho','validando','pronto') OR h.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'Cancelamento permitido somente antes da confirmação' USING ERRCODE='22023'; END IF;
 UPDATE public.chip_imports SET status='cancelado',finished_at=now() WHERE id=p_import_id RETURNING * INTO h;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data) VALUES(h.actor_id,'importacao_cancelada','importacao',p_import_id,jsonb_build_object('status',h.status));
 RETURN to_jsonb(h);
END $$;

-- Sem acesso anônimo ou escrita direta; funções internas inacessíveis.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA chip_import_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.create_chip_import(text,text,text,integer,jsonb,boolean),public.stage_chip_import_rows(uuid,jsonb),public.validate_chip_import_batch(uuid,integer),public.confirm_chip_import(uuid,boolean),public.process_chip_import_batch(uuid,integer),public.get_chip_import_progress(uuid),public.finish_chip_import(uuid),public.cancel_chip_import(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_chip_import(text,text,text,integer,jsonb,boolean),public.stage_chip_import_rows(uuid,jsonb),public.validate_chip_import_batch(uuid,integer),public.confirm_chip_import(uuid,boolean),public.process_chip_import_batch(uuid,integer),public.get_chip_import_progress(uuid),public.finish_chip_import(uuid),public.cancel_chip_import(uuid) TO authenticated;
-- O importador anterior não preenche origem: impedir novas chamadas até migração do frontend.
REVOKE EXECUTE ON FUNCTION public.import_chips(uuid,text,jsonb,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION public.process_chip_import_batch(uuid,integer) IS 'RPC autenticada, escrita restrita ao proprietário ativo, trava do cabeçalho, lotes de até 200, resultado idempotente e auditoria por triggers.';
COMMIT;
