-- Maintenance transaction. Bind __REFERENCES__ to a JSONB array of document and codigo_externo pairs.
LOCK TABLE public.customers IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE refs ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset(__REFERENCES__) AS x(document text, codigo_externo text);
ALTER TABLE refs ADD PRIMARY KEY (document), ADD UNIQUE (codigo_externo);
CREATE TEMP TABLE prior_links ON COMMIT DROP AS SELECT id,client_id FROM public.chips WHERE client_id IS NOT NULL;
CREATE TEMP TABLE patched ON COMMIT DROP AS
SELECT c.id, to_jsonb(c) AS original,
  CASE WHEN length(c.document)=11 THEN 'PF' ELSE 'PJ' END AS person_type,
  r.codigo_externo AS code,
  nullif(trim(c.tipo_pessoa),'') IS NULL AS fill_type,
  nullif(trim(c.codigo_externo),'') IS NULL AND r.codigo_externo IS NOT NULL AS fill_code
FROM public.customers c LEFT JOIN refs r ON r.document=c.document
WHERE public.valid_document(c.document)
AND (nullif(trim(c.tipo_pessoa),'') IS NULL OR
     (nullif(trim(c.codigo_externo),'') IS NULL AND r.codigo_externo IS NOT NULL));
DO $$
DECLARE batch uuid:=gen_random_uuid();
BEGIN
 IF EXISTS (SELECT FROM refs r JOIN public.customers c ON c.codigo_externo=r.codigo_externo AND c.document<>r.document)
 THEN RAISE EXCEPTION 'Código externo em uso'; END IF;
 UPDATE public.customers c SET
   tipo_pessoa=CASE WHEN p.fill_type THEN p.person_type ELSE c.tipo_pessoa END,
   codigo_externo=CASE WHEN p.fill_code THEN p.code ELSE c.codigo_externo END,
   revision=c.revision+1,updated_at=now(),updated_by=batch
 FROM patched p WHERE p.id=c.id;
 INSERT INTO public.customer_history(customer_id,action,actor_id,actor_name,before_data,after_data)
 SELECT c.id,'cliente_editado',batch,'Complemento Carblock',p.original,to_jsonb(c)
 FROM public.customers c JOIN patched p ON p.id=c.id;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 SELECT batch,'cliente_editado','cliente',c.id,p.original,to_jsonb(c)
 FROM public.customers c JOIN patched p ON p.id=c.id;
 IF EXISTS (SELECT FROM prior_links p FULL JOIN (SELECT id,client_id FROM public.chips WHERE client_id IS NOT NULL) ch USING(id)
            WHERE p.client_id IS DISTINCT FROM ch.client_id)
 THEN RAISE EXCEPTION 'Vínculos divergentes'; END IF;
END $$;
SELECT count(*) FILTER (WHERE fill_type) types,count(*) FILTER (WHERE fill_code) codes,
 (SELECT count(*) FROM prior_links) links FROM patched;
