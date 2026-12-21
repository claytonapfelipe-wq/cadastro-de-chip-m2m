-- Registro interno de cobranças geradas externamente. Não envia e-mail, WhatsApp,
-- boleto ou Pix. Uma linha corresponde a uma fatura externa, com baixa manual.
CREATE TABLE IF NOT EXISTS public.reseller_manual_charges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE RESTRICT,
 competence text NOT NULL CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 reference text CHECK (reference IS NULL OR length(reference) BETWEEN 1 AND 80),
 description text NOT NULL CHECK (length(btrim(description)) BETWEEN 3 AND 500),
 total_cents bigint NOT NULL CHECK (total_cents BETWEEN 1 AND 1000000000),
 due_date date NOT NULL,
 status text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','paga')),
 paid_cents bigint NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= total_cents),
 paid_at timestamptz,
 notes text CHECK (notes IS NULL OR length(notes)<=2000),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 paid_by uuid REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT reseller_manual_charges_status_consistent CHECK (
  (status='aberta' AND paid_cents=0 AND paid_at IS NULL AND paid_by IS NULL)
  OR (status='paga' AND paid_cents=total_cents AND paid_at IS NOT NULL AND paid_by IS NOT NULL)
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS reseller_manual_charges_external_reference
  ON public.reseller_manual_charges(reseller_id,reference) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS reseller_manual_charges_reseller ON public.reseller_manual_charges(reseller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS reseller_manual_charges_competence ON public.reseller_manual_charges(competence,due_date);
ALTER TABLE public.reseller_manual_charges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reseller_manual_charges_read ON public.reseller_manual_charges;
CREATE POLICY reseller_manual_charges_read ON public.reseller_manual_charges FOR SELECT TO authenticated
 USING (public.is_active_user((select auth.uid())));
GRANT SELECT ON public.reseller_manual_charges TO authenticated;

CREATE OR REPLACE FUNCTION public.record_reseller_manual_charge(
 p_reseller uuid,p_competence text,p_description text,p_total_cents bigint,
 p_due_date date,p_reference text DEFAULT NULL,p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_user uuid:=auth.uid();v_id uuid;v_num bigint;v_name text;
BEGIN
 IF NOT public.is_active_user(v_user) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 SELECT coalesce(nullif(r.trade_name,''),nullif(r.legal_name,''),r.name) INTO v_name
 FROM public.resellers r WHERE r.id=p_reseller;
 IF NOT FOUND THEN RAISE EXCEPTION 'Revendedor inexistente' USING ERRCODE='P0002'; END IF;
 IF p_competence IS NULL OR p_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  OR length(btrim(coalesce(p_description,''))) NOT BETWEEN 3 AND 500
  OR p_total_cents IS NULL OR p_total_cents NOT BETWEEN 1 AND 1000000000
  OR p_due_date IS NULL OR length(coalesce(p_reference,'')) > 80
  OR length(coalesce(p_notes,'')) > 2000 THEN
  RAISE EXCEPTION 'Preencha competência, descrição, valor e vencimento válidos.' USING ERRCODE='22023';
 END IF;
 INSERT INTO public.reseller_manual_charges(
 reseller_id,competence,description,total_cents,due_date,reference,notes,created_by)
 VALUES(p_reseller,p_competence,btrim(p_description),p_total_cents,p_due_date,
 nullif(btrim(coalesce(p_reference,'')),''),nullif(btrim(coalesce(p_notes,'')),''),v_user)
 RETURNING id,number INTO v_id,v_num;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 VALUES(v_user,'cobranca_interna_registrada','reseller',p_reseller,
 jsonb_build_object('charge_id',v_id,'number',v_num,'competence',p_competence,
 'value_cents',p_total_cents,'due_date',p_due_date,'reference',p_reference));
 -- Aviso SOMENTE interno: equipe logada/PWA. Não chama qualquer provedor de cobrança.
 INSERT INTO public.admin_notices(title,body,scope,channels,created_by,href)
 VALUES('Cobrança registrada — '||left(v_name,90),
 'Cobrança interna nº '||v_num||' · vencimento '||to_char(p_due_date,'DD/MM/YYYY')||
 ' · R$ '||to_char(p_total_cents/100.0,'FM999999990D00'),
 'todos',ARRAY['web'],v_user,'/revendedores/'||p_reseller::text);
 INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
 VALUES('financeiro',NULL,'Cobrança registrada — '||left(v_name,90),
 'Registro interno nº '||v_num||' aguardando pagamento.',
 '/revendedores/'||p_reseller::text);
 RETURN jsonb_build_object('id',v_id,'number',v_num,'status','aberta');
END $body$;

CREATE OR REPLACE FUNCTION public.pay_reseller_manual_charge(p_charge uuid,p_notes text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_user uuid:=auth.uid();v_charge public.reseller_manual_charges;v_name text;
BEGIN
 IF NOT public.is_active_user(v_user) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501'; END IF;
 IF length(coalesce(p_notes,''))>2000 THEN RAISE EXCEPTION 'Observação muito longa' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_charge FROM public.reseller_manual_charges WHERE id=p_charge FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada' USING ERRCODE='P0002'; END IF;
 IF v_charge.status='paga' THEN RAISE EXCEPTION 'Cobrança já está paga; segunda baixa bloqueada.' USING ERRCODE='22023'; END IF;
 UPDATE public.reseller_manual_charges SET status='paga',paid_cents=total_cents,
 paid_at=now(),paid_by=v_user,updated_at=now(),
 notes=CASE WHEN btrim(coalesce(p_notes,''))='' THEN notes
 ELSE concat_ws(E'\n',notes,'Baixa: '||btrim(p_notes)) END
 WHERE id=p_charge;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 VALUES(v_user,'cobranca_interna_paga','reseller',v_charge.reseller_id,
 jsonb_build_object('charge_id',v_charge.id,'status','aberta'),
 jsonb_build_object('charge_id',v_charge.id,'status','paga','value_cents',v_charge.total_cents));
 SELECT coalesce(nullif(trade_name,''),nullif(legal_name,''),name) INTO v_name
 FROM public.resellers WHERE id=v_charge.reseller_id;
 INSERT INTO public.admin_notices(title,body,scope,channels,created_by,href)
 VALUES('Pagamento confirmado — '||left(coalesce(v_name,'Revendedor'),90),
 'Cobrança interna nº '||v_charge.number||' marcada como paga pela equipe.',
 'todos',ARRAY['web'],v_user,'/revendedores/'||v_charge.reseller_id::text);
 INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
 VALUES('financeiro',NULL,'Pagamento confirmado — '||left(coalesce(v_name,'Revendedor'),90),
 'Cobrança interna nº '||v_charge.number||' marcada como paga.',
 '/revendedores/'||v_charge.reseller_id::text);
 RETURN jsonb_build_object('id',v_charge.id,'status','paga','paid_cents',v_charge.total_cents);
END $body$;
REVOKE ALL ON FUNCTION public.record_reseller_manual_charge(uuid,text,text,bigint,date,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.pay_reseller_manual_charge(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_reseller_manual_charge(uuid,text,text,bigint,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_reseller_manual_charge(uuid,text) TO authenticated;
DO $$
BEGIN
 IF NOT EXISTS(
 SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
 AND schemaname='public' AND tablename='reseller_manual_charges') THEN
 ALTER PUBLICATION supabase_realtime ADD TABLE public.reseller_manual_charges;
 END IF;
END $$;
