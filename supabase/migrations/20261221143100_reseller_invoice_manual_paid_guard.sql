-- Bloquear baixa duplicada de fatura existente; preservar valores históricos.
CREATE OR REPLACE FUNCTION public.mark_reseller_invoice_paid(p_invoice uuid, p_paid_cents integer DEFAULT NULL::integer, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_user uuid := auth.uid(); v_inv public.reseller_invoices;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_inv FROM public.reseller_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fatura nao encontrada.' USING ERRCODE = 'P0002'; END IF;
  IF v_inv.status = 'paga' THEN
    RAISE EXCEPTION 'Fatura já está paga; segunda baixa bloqueada.' USING ERRCODE='22023';
  END IF;
  IF v_inv.status = 'cancelada' THEN
    RAISE EXCEPTION 'Fatura cancelada nao pode ser paga.' USING ERRCODE = '22023';
  END IF;
  -- A função de fatura é de quitação integral. Parcelamentos têm baixa própria no carnê.
  IF p_paid_cents IS NOT NULL AND p_paid_cents <> v_inv.total_cents THEN
    RAISE EXCEPTION 'Fatura só pode ser marcada paga com o valor integral. Para parcelar, utilize o carnê.' USING ERRCODE='22023';
  END IF;
  UPDATE public.reseller_invoices SET
    status = 'paga', paid_at = now(),
    paid_cents = coalesce(p_paid_cents, v_inv.total_cents),
    notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
    updated_at = now()
  WHERE id = p_invoice RETURNING * INTO v_inv;
  RETURN to_jsonb(v_inv);
END $function$

