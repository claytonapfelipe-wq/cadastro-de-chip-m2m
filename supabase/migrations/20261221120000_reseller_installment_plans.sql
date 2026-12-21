-- Carnês de serviços/produtos avulsos, independentes das faturas mensais.
-- Nenhum carnê é gerado automaticamente. Sem integração de boleto/Pix.
CREATE TABLE IF NOT EXISTS public.reseller_installment_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK (kind IN ('produto','servico')),
 description text NOT NULL CHECK (length(btrim(description)) BETWEEN 3 AND 500),
 notes text,
 cadence text NOT NULL CHECK (cadence IN ('semanal','quinzenal','mensal')),
 installments_count integer NOT NULL CHECK (installments_count BETWEEN 1 AND 60),
 total_cents bigint NOT NULL CHECK (total_cents BETWEEN 1 AND 1000000000),
 first_due_date date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid REFERENCES auth.users(id)
);
CREATE TABLE IF NOT EXISTS public.reseller_installments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES public.reseller_installment_plans(id) ON DELETE RESTRICT,
 installment_no integer NOT NULL CHECK (installment_no BETWEEN 1 AND 60),
 due_date date NOT NULL,
 amount_cents bigint NOT NULL CHECK (amount_cents > 0),
 paid_cents bigint NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= amount_cents),
 paid_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(plan_id,installment_no)
);
CREATE INDEX IF NOT EXISTS reseller_plans_reseller_date ON public.reseller_installment_plans(reseller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS reseller_installments_due ON public.reseller_installments(due_date);
ALTER TABLE public.reseller_installment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reseller_installments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reseller_plans_read" ON public.reseller_installment_plans;
CREATE POLICY "reseller_plans_read" ON public.reseller_installment_plans FOR SELECT TO authenticated
 USING (public.is_active_user((select auth.uid())));
DROP POLICY IF EXISTS "reseller_installments_read" ON public.reseller_installments;
CREATE POLICY "reseller_installments_read" ON public.reseller_installments FOR SELECT TO authenticated
 USING (public.is_active_user((select auth.uid())));
GRANT SELECT ON public.reseller_installment_plans,public.reseller_installments TO authenticated;

CREATE OR REPLACE FUNCTION public.create_reseller_installment_plan(
 p_reseller uuid,p_kind text,p_description text,p_notes text,p_cadence text,
 p_total_cents bigint,p_count integer,p_first_due date
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_id uuid; v_i integer; v_due date; v_base bigint; v_amount bigint; v_actor uuid := auth.uid();
BEGIN
 IF NOT public.is_active_admin(v_actor) THEN RAISE EXCEPTION 'Somente administrador pode emitir carnês.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.resellers WHERE id=p_reseller AND active) THEN RAISE EXCEPTION 'Revendedor não encontrado ou inativo.' USING ERRCODE='22023'; END IF;
 IF p_kind NOT IN ('produto','servico') OR p_cadence NOT IN ('semanal','quinzenal','mensal')
 OR length(btrim(coalesce(p_description,''))) NOT BETWEEN 3 AND 500
 OR p_total_cents IS NULL OR p_total_cents < 1 OR p_total_cents > 1000000000
 OR p_count IS NULL OR p_count NOT BETWEEN 1 AND 60
 OR p_total_cents < p_count OR p_first_due IS NULL
 OR length(coalesce(p_notes,'')) > 2000
 THEN RAISE EXCEPTION 'Dados inválidos do carnê: revise valor, descrição, vencimento e parcelas.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.reseller_installment_plans(reseller_id,kind,description,notes,cadence,total_cents,installments_count,first_due_date,created_by)
 VALUES (p_reseller,p_kind,btrim(p_description),nullif(btrim(coalesce(p_notes,'')),''),p_cadence,p_total_cents,p_count,p_first_due,v_actor) RETURNING id INTO v_id;
 v_base := p_total_cents / p_count;
 FOR v_i IN 1..p_count LOOP
  IF p_cadence='semanal' THEN v_due:=p_first_due+(7*(v_i-1));
  ELSIF p_cadence='quinzenal' THEN v_due:=p_first_due+(15*(v_i-1));
  ELSE v_due:=(p_first_due + ((v_i-1)::text || ' months')::interval)::date;
  END IF;
  v_amount:=CASE WHEN v_i=p_count THEN p_total_cents-v_base*(p_count-1) ELSE v_base END;
  INSERT INTO public.reseller_installments(plan_id,installment_no,due_date,amount_cents)
  VALUES(v_id,v_i,v_due,v_amount);
 END LOOP;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 VALUES(v_actor,'carne_revendedor_criado','reseller',p_reseller,
 jsonb_build_object('plano',v_id,'total_cents',p_total_cents,'parcelas',p_count,'periodicidade',p_cadence,'motivo',p_description));
 RETURN v_id;
END $body$;

CREATE OR REPLACE FUNCTION public.register_reseller_installment_payment(
 p_installment uuid,p_amount_cents bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE v_row public.reseller_installments; v_plan public.reseller_installment_plans; v_actor uuid := auth.uid(); v_new bigint;
BEGIN
 IF NOT public.is_active_admin(v_actor) THEN RAISE EXCEPTION 'Somente administrador pode registrar pagamentos.' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_row FROM public.reseller_installments WHERE id=p_installment FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Parcela inexistente.' USING ERRCODE='P0002'; END IF;
 IF p_amount_cents IS NULL OR p_amount_cents<=0 OR p_amount_cents > (v_row.amount_cents-v_row.paid_cents)
 THEN RAISE EXCEPTION 'Valor excede saldo da parcela ou é inválido.' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_plan FROM public.reseller_installment_plans WHERE id=v_row.plan_id;
 v_new:=v_row.paid_cents+p_amount_cents;
 UPDATE public.reseller_installments SET paid_cents=v_new,
 paid_at=CASE WHEN v_new=amount_cents THEN now() ELSE NULL END, updated_at=now()
 WHERE id=p_installment;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 VALUES(v_actor,'pagamento_parcela_revendedor','reseller',v_plan.reseller_id,
 jsonb_build_object('plano',v_plan.id,'parcela',p_installment,'valor_pago_cents',p_amount_cents,'acumulado_cents',v_new));
 RETURN jsonb_build_object('ok',true,'paid_cents',v_new,'remaining_cents',v_row.amount_cents-v_new);
END $body$;
REVOKE ALL ON FUNCTION public.create_reseller_installment_plan(uuid,text,text,text,text,bigint,integer,date) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.register_reseller_installment_payment(uuid,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_reseller_installment_plan(uuid,text,text,text,text,bigint,integer,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_reseller_installment_payment(uuid,bigint) TO authenticated;
