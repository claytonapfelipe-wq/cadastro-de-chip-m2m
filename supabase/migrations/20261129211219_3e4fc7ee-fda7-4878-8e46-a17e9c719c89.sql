ALTER TABLE public.chips ADD COLUMN last_connection_at timestamptz;
CREATE TABLE public.import_batches(id uuid PRIMARY KEY,actor_id uuid NOT NULL,file_name text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.import_batches TO authenticated;GRANT SELECT,INSERT ON public.import_batches TO service_role;
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY import_batches_read ON public.import_batches FOR SELECT TO authenticated USING(actor_id=(select auth.uid()) OR (select public.is_active_admin((select auth.uid()))));
CREATE INDEX import_batches_actor ON public.import_batches(actor_id,created_at DESC);
CREATE TRIGGER import_batches_immutable BEFORE UPDATE OR DELETE ON public.import_batches FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
DO $fix$ DECLARE d text;BEGIN
SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
d:=replace(d,'NEW.msisdn := nullif(regexp_replace(btrim(coalesce(NEW.msisdn,'''')), ''\s'', '''', ''g''),'''' );','NEW.msisdn := nullif(public.normalize_iccid(NEW.msisdn),'''');');
d:=replace(d,'NEW.msisdn := nullif(regexp_replace(btrim(coalesce(NEW.msisdn,'''')), ''\s'', '''', ''g''),'''');','NEW.msisdn := nullif(public.normalize_iccid(NEW.msisdn),'''');');
d:=replace(d,'IF NEW.status=''ativo'' AND', 'IF NEW.last_connection_at > now() THEN RAISE EXCEPTION ''Última conexão não pode estar no futuro.'' USING ERRCODE=''22023'';END IF; IF NEW.status=''ativo'' AND');EXECUTE d;
SELECT pg_get_functiondef('public.save_chip(jsonb,uuid[])'::regprocedure) INTO d;
d:=replace(d,'nullif(regexp_replace(btrim(coalesce(p_data->>''msisdn'','''')), ''\s'','''',''g''),'''')','nullif(public.normalize_iccid(p_data->>''msisdn''),'''')');EXECUTE d;
END $fix$;
CREATE FUNCTION public.import_chips(p_id uuid,p_file text,p_rows jsonb,p_confirm boolean,p_allow_duplicate_lines boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); cached public.import_batches; row_data jsonb; cid uuid; line text; ids uuid[]; result jsonb:='[]'; report jsonb; outcome text; message text; record_number int; saved int:=0; skipped int:=0; failed int:=0; last_at timestamptz;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';END IF;
 IF p_id IS NULL OR NOT coalesce(p_confirm,false) OR p_file IS NULL OR length(p_file) NOT BETWEEN 1 AND 200 OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Confirme lote de 1 a 200 linhas.' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('chip_import:'||p_id::text,0));SELECT * INTO cached FROM public.import_batches WHERE id=p_id;
 IF FOUND THEN IF cached.actor_id<>u THEN RAISE EXCEPTION 'Lote pertence a outro usuário' USING ERRCODE='42501';END IF;RETURN cached.result;END IF;
 FOR row_data IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
 outcome:='erro';message:=NULL;cid:=NULL;record_number:=coalesce((row_data->>'record')::int,0);
 BEGIN
 IF record_number<1 OR EXISTS(SELECT 1 FROM jsonb_object_keys(row_data) k WHERE k NOT IN('record','msisdn','iccid','imei','carrier_id','supplier_id','purchase_date','activation_date','last_connection_at','notes')) THEN RAISE EXCEPTION 'Campos ou número de linha inválidos.' USING ERRCODE='22023';END IF;
 IF jsonb_typeof(row_data->'iccid') IS DISTINCT FROM 'string' OR EXISTS(SELECT 1 FROM public.chips WHERE iccid=public.normalize_iccid(row_data->>'iccid')) THEN IF jsonb_typeof(row_data->'iccid') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'ICCID deve ser texto, sem perda de precisão.' USING ERRCODE='22023';END IF;outcome:='duplicado';message:='ICCID já cadastrado; nenhum dado existente foi alterado.';skipped:=skipped+1;
 ELSE
 line:=nullif(public.normalize_iccid(row_data->>'msisdn'),'');ids:='{}'::uuid[];
 IF line IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('chip_line:'||line,0));IF coalesce(p_allow_duplicate_lines,false) THEN SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) INTO ids FROM public.chips WHERE msisdn=line;END IF;END IF;
 cid:=public.save_chip(row_data-ARRAY['record','activation_date','last_connection_at'],ids);
 IF nullif(row_data->>'activation_date','') IS NOT NULL THEN PERFORM public.chip_action(cid,1,'chip_ativado',(row_data->>'activation_date')::date);END IF;
 IF nullif(row_data->>'last_connection_at','') IS NOT NULL THEN last_at:=(row_data->>'last_connection_at')::timestamptz;PERFORM set_config('app.chip_action','chip_editado',true);UPDATE public.chips SET last_connection_at=last_at WHERE id=cid;END IF;
 outcome:='salvo';saved:=saved+1;
 END IF;
 EXCEPTION WHEN unique_violation THEN outcome:='duplicado';message:='ICCID cadastrado por outra importação.';skipped:=skipped+1;
 WHEN OTHERS THEN outcome:='erro';message:=CASE WHEN SQLSTATE IN('22023','23505','P0001','P0002') THEN SQLERRM ELSE 'Dados inválidos para esta linha.' END;failed:=failed+1;cid:=NULL;
 END;
 result:=result||jsonb_build_array(jsonb_build_object('record',record_number,'iccid',row_data->>'iccid','status',outcome,'message',message,'chip_id',cid));
 END LOOP;
 report:=jsonb_build_object('results',result,'saved',saved,'duplicates',skipped,'errors',failed);
 INSERT INTO public.import_batches(id,actor_id,file_name,result) VALUES(p_id,u,p_file,report);
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data) VALUES(u,'chips_importados','importacao',p_id,jsonb_build_object('file_name',p_file,'saved',saved,'duplicates',skipped,'errors',failed));
 RETURN report;
END $$;
CREATE FUNCTION public.export_data(p_module text,p_filter jsonb,p_format text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rows jsonb:='[]';part jsonb;page int:=0;total int;u uuid:=auth.uid();q text:=lower(left(coalesce(p_filter->>'q',''),100));st text:=coalesce(p_filter->>'status','todos');
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';END IF;
 IF p_module IS NULL OR p_module NOT IN('chips','clientes','fornecedores','conferencias') OR p_format IS NULL OR p_format NOT IN('xlsx','docx','txt') THEN RAISE EXCEPTION 'Exportação inválida' USING ERRCODE='22023';END IF;
 IF p_module='fornecedores' THEN
 WITH f AS(SELECT s.*,coalesce((SELECT string_agg(c.name,', ' ORDER BY c.name) FROM public.supplier_carriers sc JOIN public.carriers c ON c.id=sc.carrier_id WHERE sc.supplier_id=s.id),'') AS carrier_names FROM public.suppliers s WHERE (q='' OR position(q in lower(s.company_name||' '||coalesce(s.contact_name,'')||' '||coalesce(s.email,'')||' '||coalesce(s.phone,'')))>0) AND(st='todos' OR s.active=(st='ativos')) AND(nullif(p_filter->>'carrier','') IS NULL OR EXISTS(SELECT 1 FROM public.supplier_carriers sc WHERE sc.supplier_id=s.id AND sc.carrier_id::text=p_filter->>'carrier'))),ordered AS(SELECT * FROM f ORDER BY CASE WHEN p_filter->>'sort'='nome_desc' THEN company_name END DESC,CASE WHEN p_filter->>'sort'='atualizado' THEN updated_at END DESC,company_name,id LIMIT 10001) SELECT coalesce(jsonb_agg(to_jsonb(ordered)),'[]'::jsonb) INTO rows FROM ordered;total:=jsonb_array_length(rows);
 ELSE
 LOOP
 IF p_module='chips' THEN part:=public.list_chips(p_filter||jsonb_build_object('page',page));ELSIF p_module='clientes' THEN part:=public.list_customers(p_filter||jsonb_build_object('page',page));ELSE part:=public.list_conferences(p_filter||jsonb_build_object('page',page));END IF;
 total:=(part->>'total')::int;IF total>10000 THEN RAISE EXCEPTION 'Exportação limitada a 10.000 registros. Refine os filtros.' USING ERRCODE='22023';END IF;
 rows:=rows||(part->'rows');EXIT WHEN jsonb_array_length(rows)>=total;page:=page+1;END LOOP;
 END IF;
 IF total>10000 THEN RAISE EXCEPTION 'Exportação limitada a 10.000 registros. Refine os filtros.' USING ERRCODE='22023';END IF;
 INSERT INTO public.audit_log(actor_id,action,entity_type,after_data) VALUES(u,'exportacao_preparada','exportacao',jsonb_build_object('module',p_module,'format',p_format,'filter',p_filter-'page','count',total));
 RETURN jsonb_build_object('rows',rows,'count',total,'preparedAt',now());
END $$;
REVOKE EXECUTE ON FUNCTION public.import_chips(uuid,text,jsonb,boolean,boolean),public.export_data(text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.import_chips(uuid,text,jsonb,boolean,boolean),public.export_data(text,jsonb,text) TO authenticated,service_role;
COMMENT ON FUNCTION public.import_chips(uuid,text,jsonb,boolean,boolean) IS 'Active-user controlled import: explicit confirmation, <=200 reviewed rows per batch, unique idempotency key, row savepoints, existing ICCIDs skipped, duplicate-line permission, atomic chip audit.';
COMMENT ON FUNCTION public.export_data(text,jsonb,text) IS 'Active-user export of four operational modules only; their rows are visible to every active operational user under matching RLS. Filters applied, <=10000 rows, real actor and exact count audited. No user/admin audit exports.';