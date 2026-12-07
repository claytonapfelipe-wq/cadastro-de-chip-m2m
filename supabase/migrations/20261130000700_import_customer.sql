-- Resolver por documento ou nome exato, sem selecionar arbitrariamente homônimos.
CREATE FUNCTION public.resolve_import_customer(p_value text) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v text:=btrim(coalesce(p_value,'')); n integer; cid uuid; enabled boolean;
BEGIN
 IF v='' THEN RETURN NULL; END IF;
 IF v ~ '^[0-9./ -]+$' THEN
  SELECT count(*) INTO n FROM public.customers WHERE document=regexp_replace(v,'[^0-9]','','g');
  SELECT id,active INTO cid,enabled FROM public.customers WHERE document=regexp_replace(v,'[^0-9]','','g');
 ELSE
  SELECT count(*) INTO n FROM public.customers WHERE lower(btrim(name))=lower(v);
  SELECT id,active INTO cid,enabled FROM public.customers WHERE lower(btrim(name))=lower(v) LIMIT 1;
 END IF;
 IF n=0 THEN RAISE EXCEPTION 'Cliente não encontrado.' USING ERRCODE='22023'; END IF;
 IF n>1 THEN RAISE EXCEPTION 'Cliente ambíguo. Informe CPF/CNPJ.' USING ERRCODE='22023'; END IF;
 IF NOT enabled THEN RAISE EXCEPTION 'Cliente inativo.' USING ERRCODE='22023'; END IF;
 RETURN cid;
END $$;
REVOKE EXECUTE ON FUNCTION public.resolve_import_customer(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.resolve_import_customer(text) TO authenticated;
CREATE OR REPLACE FUNCTION public.preview_import_rows(p_rows jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE r jsonb:='[]'; v jsonb; cid uuid; err text; nm text;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Prévia limitada a 200 linhas por lote' USING ERRCODE='22023'; END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  cid:=NULL;err:=NULL;nm:=NULL;
  BEGIN cid:=public.resolve_import_customer(v->>'customer'); SELECT name INTO nm FROM public.customers WHERE id=cid;
  EXCEPTION WHEN SQLSTATE '22023' THEN err:=SQLERRM; END;
  r:=r||jsonb_build_array(jsonb_build_object('record',(v->>'record')::int,'duplicate',EXISTS(SELECT 1 FROM public.chips c WHERE c.iccid=public.normalize_iccid(v->>'iccid')),'lineDuplicate',nullif(public.normalize_iccid(v->>'msisdn'),'') IS NOT NULL AND EXISTS(SELECT 1 FROM public.chips c WHERE c.msisdn=public.normalize_iccid(v->>'msisdn')),'customerError',err,'customerName',nm));
 END LOOP; RETURN r;
END $$;
DO $migration$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.import_chips(uuid,text,jsonb,boolean,boolean)'::regprocedure) INTO d;
 IF position('cid:=public.save_chip(row_data-ARRAY[' in d)=0 THEN RAISE EXCEPTION 'Importador inesperado'; END IF;
 d:=replace(d,'last_at timestamptz;','last_at timestamptz; holder uuid;');
 d:=replace(d,'''last_connection_at'',''notes''','''last_connection_at'',''notes'',''customer''');
 d:=replace(d,'cid:=public.save_chip(row_data-ARRAY[''record'',''activation_date'',''last_connection_at''],ids);','holder:=public.resolve_import_customer(row_data->>''customer''); cid:=public.save_chip(row_data-ARRAY[''record'',''activation_date'',''last_connection_at'',''customer''],ids);');
 d:=replace(d,'outcome:=''salvo'';saved:=saved+1;','IF holder IS NOT NULL THEN PERFORM public.change_chip_holder(cid,(SELECT revision FROM public.chips WHERE id=cid),NULL,holder,''outro''); END IF; outcome:=''salvo'';saved:=saved+1;');
 EXECUTE d;
END $migration$;
