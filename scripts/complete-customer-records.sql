-- Run inside a single maintenance transaction after import-customers.sql.
-- Bind __PROFILES__ to a private JSONB array, never commit customer data.
LOCK TABLE public.customers IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE profiles_in ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset(__PROFILES__) AS i(
 document text, codigo_externo text, uf text, cep text, logradouro text,
 numero text, complemento text, bairro text, whatsapp text, nome_fantasia text,
 observacoes text, pais text
);
ALTER TABLE profiles_in ADD PRIMARY KEY(document), ADD UNIQUE(codigo_externo);
CREATE TEMP TABLE completed(id uuid PRIMARY KEY) ON COMMIT DROP;
DO $$
DECLARE
 i record; prior public.customers; saved public.customers;
 batch uuid:=gen_random_uuid();
BEGIN
 FOR i IN SELECT * FROM profiles_in ORDER BY document LOOP
   SELECT * INTO STRICT prior FROM public.customers WHERE document=i.document FOR UPDATE;
   IF NOT valid_document(i.document) OR prior.codigo_externo IS DISTINCT FROM i.codigo_externo
      OR prior.uf IS DISTINCT FROM i.uf OR i.cep !~ '^[0-9]{8}$'
      OR NOT customer_phone_ok(i.whatsapp) OR length(i.observacoes)>4000
      OR (prior.cep IS NOT NULL AND prior.cep IS DISTINCT FROM i.cep)
      OR (prior.logradouro IS NOT NULL AND prior.logradouro IS DISTINCT FROM i.logradouro)
      OR (prior.numero IS NOT NULL AND prior.numero IS DISTINCT FROM i.numero)
   THEN RAISE EXCEPTION 'Verifique documento, código, endereço ou contato'; END IF;
   saved:=prior;
   saved.cep:=coalesce(prior.cep,i.cep);
   saved.logradouro:=coalesce(prior.logradouro,i.logradouro);
   saved.numero:=coalesce(prior.numero,i.numero);
   saved.complemento:=coalesce(prior.complemento,i.complemento);
   saved.bairro:=coalesce(prior.bairro,i.bairro);
   saved.pais:=coalesce(prior.pais,i.pais);
   saved.whatsapp:=coalesce(prior.whatsapp,i.whatsapp);
   saved.nome_fantasia:=coalesce(prior.nome_fantasia,i.nome_fantasia);
   saved.observacoes:=coalesce(prior.observacoes,i.observacoes);
   IF saved IS NOT DISTINCT FROM prior THEN CONTINUE; END IF;
   UPDATE public.customers SET cep=saved.cep,logradouro=saved.logradouro,
     numero=saved.numero,complemento=saved.complemento,bairro=saved.bairro,pais=saved.pais,
     whatsapp=saved.whatsapp,nome_fantasia=saved.nome_fantasia,observacoes=saved.observacoes,
     updated_by=batch,updated_at=now(),revision=revision+1
   WHERE id=prior.id RETURNING * INTO saved;
   INSERT INTO public.customer_history(customer_id,action,actor_id,actor_name,before_data,after_data)
     VALUES(saved.id,'cliente_editado',batch,'Fichas Carblock',to_jsonb(prior),to_jsonb(saved));
   INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
     VALUES(batch,'cliente_editado','cliente',saved.id,to_jsonb(prior),to_jsonb(saved));
   INSERT INTO completed VALUES(saved.id);
 END LOOP;
END $$;
