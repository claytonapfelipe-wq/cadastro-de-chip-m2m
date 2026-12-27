ALTER TABLE public.customers
  ADD COLUMN tipo_pessoa text,
  ADD COLUMN nome_fantasia text,
  ADD COLUMN rg_ie text,
  ADD COLUMN data_nascimento_fundacao date,
  ADD COLUMN observacoes text,
  ADD COLUMN cep text,
  ADD COLUMN logradouro text,
  ADD COLUMN numero text,
  ADD COLUMN complemento text,
  ADD COLUMN bairro text,
  ADD COLUMN cidade text,
  ADD COLUMN uf text,
  ADD COLUMN telefone_secundario text,
  ADD COLUMN responsavel text,
  ADD COLUMN email_financeiro text,
  ADD COLUMN codigo_externo text;

CREATE FUNCTION public.customer_phone_ok(v text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path=public AS $$
 SELECT v ~ '^(55)?(1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])[0-9]{8,9}$'
$$;

CREATE OR REPLACE FUNCTION public.valid_document(v text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE d text:=upper(regexp_replace(coalesce(v,''),'[./ -]','','g')); n int; total int; digit int; i int; pass int; weights int[];
BEGIN
 n:=length(d); IF d !~ '^([0-9]{11}|[A-Z0-9]{12}[0-9]{2})$' OR d=repeat(substr(d,1,1),n) THEN RETURN false; END IF;
 FOR pass IN 1..2 LOOP total:=0;
 IF n=11 THEN FOR i IN 1..8+pass LOOP total:=total+substr(d,i,1)::int*(10+pass-i); END LOOP; digit:=(total*10)%11; IF digit=10 THEN digit:=0; END IF;
 ELSE weights:=CASE WHEN pass=1 THEN ARRAY[5,4,3,2,9,8,7,6,5,4,3,2] ELSE ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2] END; FOR i IN 1..11+pass LOOP total:=total+(ascii(substr(d,i,1))-48)*weights[i]; END LOOP; digit:=CASE WHEN total%11<2 THEN 0 ELSE 11-total%11 END;
 END IF;
 IF digit<>substr(d,n-2+pass,1)::int THEN RETURN false; END IF;
 END LOOP; RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.list_customers(p_filter jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE result jsonb; pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0))); q text:=lower(left(coalesce(p_filter->>'q',''),100)); st text:=coalesce(p_filter->>'status','todos');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 WITH f AS(SELECT c.*,(SELECT count(*) FROM public.chips ch WHERE ch.client_id=c.id) AS chip_count FROM public.customers c WHERE (q='' OR position(q in lower(c.name||' '||coalesce(c.nome_fantasia,'')||' '||c.document||' '||c.email||' '||c.phone))>0) AND (st='todos' OR c.active=(st='ativos'))), p AS(SELECT * FROM f ORDER BY CASE WHEN p_filter->>'sort'='atualizado' THEN updated_at END DESC, CASE WHEN p_filter->>'sort'='nome_desc' THEN name END DESC,name,id LIMIT 25 OFFSET pg*25)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM p),'[]'::jsonb),'total',(SELECT count(*) FROM f),'pageSize',25) INTO result; RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.save_customer(p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE extra public.customers; k text; u uuid:=auth.uid(); cid uuid:=nullif(p_data->>'id','')::uuid; r public.customers; b jsonb; d text:=upper(regexp_replace(coalesce(p_data->>'document',''),'[./ -]','','g')); nm text:=btrim(p_data->>'name'); em text:=lower(btrim(p_data->>'email')); ph text:=regexp_replace(coalesce(p_data->>'phone',''),'[^0-9]','','g');
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) AS fields(field_name) WHERE field_name NOT IN('id','revision','name','document','email','phone','tipo_pessoa','nome_fantasia','rg_ie','data_nascimento_fundacao','observacoes','cep','logradouro','numero','complemento','bairro','cidade','uf','telefone_secundario','responsavel','email_financeiro','codigo_externo')) THEN RAISE EXCEPTION 'Campos inválidos' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_data->'document') IS DISTINCT FROM 'string' OR (p_data->>'document') ~ '[^a-zA-Z0-9./ -]' OR NOT public.valid_document(d) THEN RAISE EXCEPTION 'CPF/CNPJ inválido.' USING ERRCODE='22023'; END IF;
 IF nm IS NULL OR length(nm) NOT BETWEEN 2 AND 160 OR em IS NULL OR length(em)>254 OR em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(ph) NOT BETWEEN 8 AND 15 THEN RAISE EXCEPTION 'Nome, e-mail e telefone válidos são obrigatórios.' USING ERRCODE='22023'; END IF;
 IF NOT public.customer_phone_ok(ph) AND NOT EXISTS (SELECT FROM public.customers WHERE id=cid AND phone=ph) THEN
   RAISE EXCEPTION 'Telefone ou DDD inválido.' USING ERRCODE='22023';
 END IF;
 FOR k IN SELECT jsonb_object_keys(p_data - ARRAY['id','revision','name','document','email','phone']) LOOP
   IF jsonb_typeof(p_data->k) NOT IN ('string','null') OR length(p_data->>k)> (CASE WHEN k='observacoes' THEN 4000 ELSE 254 END) THEN
     RAISE EXCEPTION 'Campo complementar inválido' USING ERRCODE='22023';
   END IF;
   p_data:=p_data || jsonb_build_object(k,nullif(btrim(p_data->>k),''));
 END LOOP;
 p_data:=p_data || jsonb_build_object('tipo_pessoa',case when length(d)=11 then 'PF' else 'PJ' end);
 IF length(d)=11 THEN p_data:=p_data || '{"nome_fantasia":null}'::jsonb; END IF;
 IF cid IS NULL THEN
   extra:=jsonb_populate_record(null::public.customers,p_data - 'revision' - 'id');
   INSERT INTO public.customers(name,document,email,phone,created_by,updated_by,
     tipo_pessoa,nome_fantasia,rg_ie,data_nascimento_fundacao,observacoes,cep,logradouro,numero,complemento,bairro,cidade,uf,telefone_secundario,responsavel,email_financeiro,codigo_externo) VALUES(nm,d,em,ph,u,u,
     extra.tipo_pessoa,extra.nome_fantasia,extra.rg_ie,extra.data_nascimento_fundacao,extra.observacoes,extra.cep,extra.logradouro,extra.numero,extra.complemento,extra.bairro,extra.cidade,extra.uf,extra.telefone_secundario,extra.responsavel,extra.email_financeiro,extra.codigo_externo) RETURNING * INTO r; cid:=r.id;
 ELSE SELECT * INTO r FROM public.customers WHERE id=cid FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Cliente não encontrado' USING ERRCODE='P0002'; END IF; IF r.revision IS DISTINCT FROM (p_data->>'revision')::int THEN RAISE EXCEPTION 'Cliente alterado; atualize a lista.' USING ERRCODE='40001'; END IF; b:=to_jsonb(r);
 extra:=jsonb_populate_record(r,p_data);
 UPDATE public.customers SET name=nm,document=d,email=em,phone=ph,
   tipo_pessoa=extra.tipo_pessoa,
   nome_fantasia=extra.nome_fantasia,
   rg_ie=extra.rg_ie,
   data_nascimento_fundacao=extra.data_nascimento_fundacao,
   observacoes=extra.observacoes,
   cep=extra.cep,
   logradouro=extra.logradouro,
   numero=extra.numero,
   complemento=extra.complemento,
   bairro=extra.bairro,
   cidade=extra.cidade,
   uf=extra.uf,
   telefone_secundario=extra.telefone_secundario,
   responsavel=extra.responsavel,
   email_financeiro=extra.email_financeiro,
   codigo_externo=extra.codigo_externo,revision=revision+1,updated_at=now(),updated_by=u WHERE id=cid RETURNING * INTO r; END IF;
 IF r.cep !~ '^[0-9]{8}$' OR r.uf !~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$'
    OR r.email_financeiro !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    OR NOT public.customer_phone_ok(r.telefone_secundario) OR r.data_nascimento_fundacao>current_date THEN
    RAISE EXCEPTION 'Verifique os dados complementares.' USING ERRCODE='22023';
 END IF;
 PERFORM public.customer_event(cid,NULL,CASE WHEN b IS NULL THEN 'cliente_criado' ELSE 'cliente_editado' END,b,to_jsonb(r)); RETURN cid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'CPF/CNPJ já cadastrado, inclusive em clientes inativos.' USING ERRCODE='23505';
END $function$;

-- Same caller and row policies as linkedLines, including all pages.
CREATE FUNCTION public.customer_monthly_total(p_customer uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT coalesce(sum(sale_cents),0)::bigint FROM public.chips
 WHERE client_id=p_customer AND public.is_active_user(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.customer_monthly_total(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.customer_monthly_total(uuid) TO authenticated;
