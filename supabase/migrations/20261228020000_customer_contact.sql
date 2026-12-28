ALTER TABLE public.customers
  ADD COLUMN cpf_responsavel text,
  ADD COLUMN whatsapp text,
  ADD COLUMN pais text,
  ADD COLUMN ponto_referencia text;

CREATE OR REPLACE FUNCTION public.save_customer(p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE extra public.customers; k text; u uuid:=auth.uid(); cid uuid:=nullif(p_data->>'id','')::uuid; r public.customers; b jsonb; d text:=upper(regexp_replace(coalesce(p_data->>'document',''),'[./ -]','','g')); nm text:=btrim(p_data->>'name'); em text:=lower(btrim(p_data->>'email')); ph text:=regexp_replace(coalesce(p_data->>'phone',''),'[^0-9]','','g');
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) AS fields(field_name) WHERE field_name NOT IN('id','revision','name','document','email','phone','tipo_pessoa','nome_fantasia','rg_ie','data_nascimento_fundacao','observacoes','cep','logradouro','numero','complemento','bairro','cidade','uf','telefone_secundario','responsavel','email_financeiro','codigo_externo','cpf_responsavel','whatsapp','pais','ponto_referencia')) THEN RAISE EXCEPTION 'Campos inválidos' USING ERRCODE='22023'; END IF;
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
     tipo_pessoa,nome_fantasia,rg_ie,data_nascimento_fundacao,observacoes,cep,logradouro,numero,complemento,bairro,cidade,uf,telefone_secundario,responsavel,email_financeiro,codigo_externo,cpf_responsavel,whatsapp,pais,ponto_referencia) VALUES(nm,d,em,ph,u,u,
     extra.tipo_pessoa,extra.nome_fantasia,extra.rg_ie,extra.data_nascimento_fundacao,extra.observacoes,extra.cep,extra.logradouro,extra.numero,extra.complemento,extra.bairro,extra.cidade,extra.uf,extra.telefone_secundario,extra.responsavel,extra.email_financeiro,extra.codigo_externo,extra.cpf_responsavel,extra.whatsapp,extra.pais,extra.ponto_referencia) RETURNING * INTO r; cid:=r.id;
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
   codigo_externo=extra.codigo_externo,
   cpf_responsavel=extra.cpf_responsavel,
   whatsapp=extra.whatsapp,
   pais=extra.pais,
   ponto_referencia=extra.ponto_referencia,
   revision=revision+1,updated_at=now(),updated_by=u WHERE id=cid RETURNING * INTO r; END IF;
 IF r.cpf_responsavel IS NOT NULL AND (r.cpf_responsavel !~ '^[0-9]{11}$' OR NOT public.valid_document(r.cpf_responsavel)) THEN
   RAISE EXCEPTION 'CPF do responsável inválido.' USING ERRCODE='22023';
 END IF;
 IF NOT public.customer_phone_ok(r.whatsapp) THEN
   RAISE EXCEPTION 'WhatsApp ou DDD inválido.' USING ERRCODE='22023';
 END IF;
 IF r.cep !~ '^[0-9]{8}$' OR r.uf !~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$'
    OR r.email_financeiro !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    OR NOT public.customer_phone_ok(r.telefone_secundario) OR r.data_nascimento_fundacao>current_date THEN
    RAISE EXCEPTION 'Verifique os dados complementares.' USING ERRCODE='22023';
 END IF;
 PERFORM public.customer_event(cid,NULL,CASE WHEN b IS NULL THEN 'cliente_criado' ELSE 'cliente_editado' END,b,to_jsonb(r)); RETURN cid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'CPF/CNPJ já cadastrado, inclusive em clientes inativos.' USING ERRCODE='23505';
END $function$;
