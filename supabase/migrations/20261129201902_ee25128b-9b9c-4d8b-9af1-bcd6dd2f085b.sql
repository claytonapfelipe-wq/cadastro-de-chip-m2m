
ALTER TABLE public.audit_log ADD COLUMN entity_type text, ADD COLUMN entity_id uuid;
CREATE INDEX audit_log_entity_idx ON public.audit_log (entity_type, entity_id);

CREATE OR REPLACE FUNCTION public.normalize_name(t text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT lower(regexp_replace(btrim(coalesce(t,'')), '\s+', ' ', 'g')) $$;

CREATE TABLE public.carriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX carriers_name_norm_uidx ON public.carriers (public.normalize_name(name));

CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  contact_name text,
  phone text,
  email text,
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id),
  updated_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suppliers_active_idx ON public.suppliers (active);
CREATE INDEX suppliers_company_norm_idx ON public.suppliers (public.normalize_name(company_name));

CREATE TABLE public.supplier_carriers (
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  carrier_id uuid NOT NULL REFERENCES public.carriers(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (supplier_id, carrier_id)
);
CREATE INDEX supplier_carriers_carrier_idx ON public.supplier_carriers (carrier_id);

REVOKE ALL ON public.carriers, public.suppliers, public.supplier_carriers FROM anon, authenticated, public;
GRANT SELECT ON public.carriers, public.suppliers, public.supplier_carriers TO authenticated;
GRANT ALL ON public.carriers, public.suppliers, public.supplier_carriers TO service_role;

ALTER TABLE public.carriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_carriers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Usuario ativo le operadoras" ON public.carriers FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user((SELECT auth.uid()))));
CREATE POLICY "Usuario ativo le fornecedores" ON public.suppliers FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user((SELECT auth.uid()))));
CREATE POLICY "Usuario ativo le vinculos" ON public.supplier_carriers FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user((SELECT auth.uid()))));

CREATE TRIGGER carriers_updated_at BEFORE UPDATE ON public.carriers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER suppliers_updated_at BEFORE UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Bloqueia exclusao fisica (inclusive pelo servidor)
CREATE OR REPLACE FUNCTION public.no_physical_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = public
AS $$ BEGIN RAISE EXCEPTION 'Exclusao fisica nao permitida; use inativacao'; END; $$;
CREATE TRIGGER carriers_no_delete BEFORE DELETE ON public.carriers FOR EACH ROW EXECUTE FUNCTION public.no_physical_delete();
CREATE TRIGGER suppliers_no_delete BEFORE DELETE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.no_physical_delete();

INSERT INTO public.carriers (name) VALUES
 ('Vivo'),('Claro'),('Tim'),('Algar Multi'),('Algar Vivo'),('Algar Tim'),
 ('Emnify Multi'),('Emnify Claro'),('Arqia Dual C'),('Arqia Connect');

-- Snapshot de fornecedor com operadoras (para auditoria)
CREATE OR REPLACE FUNCTION public.supplier_snapshot(_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'company_name', s.company_name, 'contact_name', s.contact_name, 'phone', s.phone,
    'email', s.email, 'notes', s.notes, 'active', s.active,
    'operadoras', coalesce((SELECT jsonb_agg(c.name ORDER BY c.name) FROM public.supplier_carriers sc
                   JOIN public.carriers c ON c.id = sc.carrier_id WHERE sc.supplier_id = s.id), '[]'::jsonb))
  FROM public.suppliers s WHERE s.id = _id
$$;
REVOKE EXECUTE ON FUNCTION public.supplier_snapshot(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_carrier(p_name text) RETURNS public.carriers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid := auth.uid(); v_name text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g'); r public.carriers;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF length(v_name) < 2 OR length(v_name) > 60 THEN RAISE EXCEPTION 'Nome da operadora deve ter de 2 a 60 caracteres.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.carriers WHERE public.normalize_name(name) = public.normalize_name(v_name)) THEN
    RAISE EXCEPTION 'Já existe uma operadora com este nome.' USING ERRCODE = '23505'; END IF;
  INSERT INTO public.carriers (name, created_by) VALUES (v_name, v_uid) RETURNING * INTO r;
  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid, 'operadora_criada', 'operadora', r.id, jsonb_build_object('name', r.name));
  RETURN r;
END; $$;

CREATE OR REPLACE FUNCTION public.save_supplier(
  p_id uuid, p_company_name text, p_contact_name text, p_phone text, p_email text, p_notes text, p_carrier_ids uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid(); v_id uuid; v_before jsonb; v_after jsonb;
  v_company text := regexp_replace(btrim(coalesce(p_company_name,'')), '\s+', ' ', 'g');
  v_contact text := nullif(btrim(coalesce(p_contact_name,'')), '');
  v_phone text := nullif(btrim(coalesce(p_phone,'')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email,''))), '');
  v_notes text := nullif(btrim(coalesce(p_notes,'')), '');
  v_ids uuid[] := ARRAY(SELECT DISTINCT unnest(coalesce(p_carrier_ids, '{}'::uuid[])));
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF length(v_company) < 2 OR length(v_company) > 120 THEN RAISE EXCEPTION 'Informe o nome da empresa (2 a 120 caracteres).' USING ERRCODE = '22023'; END IF;
  IF v_contact IS NOT NULL AND length(v_contact) > 120 THEN RAISE EXCEPTION 'Nome do atendente muito longo.' USING ERRCODE = '22023'; END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^[0-9()+ .-]{8,25}$' THEN RAISE EXCEPTION 'Telefone inválido.' USING ERRCODE = '22023'; END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN RAISE EXCEPTION 'E-mail inválido.' USING ERRCODE = '22023'; END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 2000 THEN RAISE EXCEPTION 'Observações muito longas (máx. 2000).' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.carriers WHERE id = ANY(v_ids)) <> coalesce(array_length(v_ids,1),0) THEN
    RAISE EXCEPTION 'Operadora inválida.' USING ERRCODE = '22023'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.suppliers (company_name, contact_name, phone, email, notes, created_by, updated_by)
      VALUES (v_company, v_contact, v_phone, v_email, v_notes, v_uid, v_uid) RETURNING id INTO v_id;
  ELSE
    PERFORM 1 FROM public.suppliers WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Fornecedor não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_id := p_id;
    v_before := public.supplier_snapshot(v_id);
    UPDATE public.suppliers SET company_name = v_company, contact_name = v_contact, phone = v_phone,
      email = v_email, notes = v_notes, updated_by = v_uid WHERE id = v_id;
  END IF;

  DELETE FROM public.supplier_carriers WHERE supplier_id = v_id AND carrier_id <> ALL(v_ids);
  INSERT INTO public.supplier_carriers (supplier_id, carrier_id)
    SELECT v_id, unnest(v_ids) ON CONFLICT DO NOTHING;

  v_after := public.supplier_snapshot(v_id);
  IF p_id IS NULL OR v_before IS DISTINCT FROM v_after THEN
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
      VALUES (v_uid, CASE WHEN p_id IS NULL THEN 'fornecedor_criado' ELSE 'fornecedor_editado' END,
              'fornecedor', v_id, v_before, v_after);
  END IF;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.set_supplier_active(p_id uuid, p_active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid := auth.uid(); v_before jsonb; v_cur boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  SELECT active INTO v_cur FROM public.suppliers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fornecedor não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_cur = p_active THEN RETURN; END IF;
  v_before := public.supplier_snapshot(p_id);
  UPDATE public.suppliers SET active = p_active, updated_by = v_uid WHERE id = p_id;
  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
    VALUES (v_uid, CASE WHEN p_active THEN 'fornecedor_reativado' ELSE 'fornecedor_inativado' END,
            'fornecedor', p_id, v_before, public.supplier_snapshot(p_id));
END; $$;

REVOKE EXECUTE ON FUNCTION public.create_carrier(text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.save_supplier(uuid,text,text,text,text,text,uuid[]) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_supplier_active(uuid,boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_carrier(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_supplier(uuid,text,text,text,text,text,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_supplier_active(uuid,boolean) TO authenticated;
