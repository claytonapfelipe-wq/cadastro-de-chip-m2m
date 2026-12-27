-- Maintenance only. Bind the placeholder to a JSONB array of validated spreadsheet rows.
-- Run the entire file in one transaction. No client grants or permanent RPC.
LOCK TABLE public.customers IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE incoming ON COMMIT DROP AS
SELECT DISTINCT * FROM jsonb_to_recordset(__ROWS__) AS x(
 document text, name text, email text, phone text, tipo_pessoa text, cidade text,
 uf text, active boolean, codigo_externo text);
ALTER TABLE incoming ADD PRIMARY KEY(document);
CREATE TEMP TABLE changes(kind text, customer_id uuid) ON COMMIT DROP;
DO $$
DECLARE
 x record; old public.customers; saved public.customers; action_name text;
 -- Batch identifier, never impersonate an operator.
 batch uuid:=gen_random_uuid();
BEGIN
 FOR x IN SELECT * FROM incoming ORDER BY document LOOP
   IF x.document !~ '^([0-9]{11}|[0-9]{14})$' OR NOT public.valid_document(x.document)
     OR x.tipo_pessoa IS DISTINCT FROM (CASE WHEN length(x.document)=11 THEN 'PF' ELSE 'PJ' END)
     OR coalesce(x.uf,'') !~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$'
     OR coalesce(length(trim(x.cidade)),0) NOT BETWEEN 1 AND 254 THEN
     RAISE EXCEPTION 'Documento, tipo ou localização inválidos';
   END IF;
   SELECT * INTO old FROM public.customers WHERE document=x.document FOR UPDATE;
   IF FOUND THEN
     UPDATE public.customers c SET
       tipo_pessoa=CASE WHEN coalesce(trim(c.tipo_pessoa),'')='' THEN x.tipo_pessoa ELSE c.tipo_pessoa END,
       cidade=CASE WHEN coalesce(trim(c.cidade),'')='' THEN x.cidade ELSE c.cidade END,
       uf=CASE WHEN coalesce(trim(c.uf),'')='' THEN x.uf ELSE c.uf END,
       revision=c.revision+1,updated_at=now(),updated_by=batch
     WHERE c.id=old.id AND (coalesce(trim(c.tipo_pessoa),'')='' OR coalesce(trim(c.cidade),'')='' OR coalesce(trim(c.uf),'')='')
     RETURNING * INTO saved;
     IF NOT FOUND THEN CONTINUE; END IF;
     action_name:='cliente_editado';
   ELSE
     IF NOT public.customer_phone_ok(coalesce(x.phone,'')) OR coalesce(length(x.name),0) NOT BETWEEN 2 AND 160
       OR length(x.email)>254 OR coalesce(x.email,'') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
       RAISE EXCEPTION 'Cadastro novo inválido';
     END IF;
     INSERT INTO public.customers(document,name,email,phone,tipo_pessoa,cidade,uf,active,codigo_externo,created_by,updated_by)
       VALUES(x.document,x.name,x.email,x.phone,x.tipo_pessoa,x.cidade,x.uf,x.active,x.codigo_externo,batch,batch)
       RETURNING * INTO saved;
     action_name:='cliente_criado';
   END IF;
   INSERT INTO public.customer_history(customer_id,action,actor_id,actor_name,before_data,after_data)
     VALUES(saved.id,action_name,batch,'Importação Carblock',CASE WHEN old.id IS NOT NULL THEN to_jsonb(old) END,to_jsonb(saved));
   INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
     VALUES(batch,action_name,'cliente',saved.id,CASE WHEN old.id IS NOT NULL THEN to_jsonb(old) END,to_jsonb(saved));
   INSERT INTO changes VALUES(action_name,saved.id);
 END LOOP;
END $$;
SELECT kind,count(*) FROM changes GROUP BY kind;
