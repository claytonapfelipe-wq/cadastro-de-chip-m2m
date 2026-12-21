-- Snapshot de leitura antes da mudança.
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
  IF v_inv.status = 'cancelada' THEN
    RAISE EXCEPTION 'Fatura cancelada nao pode ser paga.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.reseller_invoices SET
    status = 'paga', paid_at = now(),
    paid_cents = coalesce(p_paid_cents, v_inv.total_cents),
    notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
    updated_at = now()
  WHERE id = p_invoice RETURNING * INTO v_inv;
  RETURN to_jsonb(v_inv);
END $function$


CREATE OR REPLACE FUNCTION public.reseller_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_comp text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_total integer; v_ativos integer; v_veiculos integer := 0;
  v_chips integer; v_chips_ativos integer; v_sem_uso integer;
  v_apurado integer := 0; v_lista jsonb := '[]'::jsonb;
  r record; v_veh integer; v_sub integer; v_chipqtd integer; v_serv integer; v_valor integer;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select count(*), count(*) filter (where active) into v_total, v_ativos from public.resellers;

  select count(*), count(*) filter (where status = 'ativo'),
         count(*) filter (where status in ('aguardando_ativacao', 'inativo'))
  into v_chips, v_chips_ativos, v_sem_uso
  from public.chips where reseller_id is not null;

  for r in select id, name, legal_name, trade_name, active, band_cents, minimum_cents,
                  chip_unit_cents, base_vehicles, pricing_mode, vehicle_unit_cents
           from public.resellers order by name
  loop
    v_veh := public.reseller_current_vehicles(r.id, v_comp);
    v_sub := greatest(
      public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents),
      r.minimum_cents);

    -- todo chip vinculado é cobrado, menos cancelado e descartado
    v_chipqtd := public.reseller_billed_chips(r.id);

    select coalesce(sum(quantity * unit_cents), 0) into v_serv
      from public.reseller_charges where reseller_id = r.id and active;

    v_valor := v_sub + (v_chipqtd * r.chip_unit_cents) + v_serv;
    v_veiculos := v_veiculos + v_veh;
    v_apurado := v_apurado + v_valor;
    v_lista := v_lista || jsonb_build_array(jsonb_build_object(
      'id', r.id, 'name', coalesce(r.trade_name, r.legal_name, r.name),
      'active', r.active, 'vehicles', v_veh, 'chip_count', v_chipqtd,
      'services_cents', v_serv, 'amount_cents', v_valor,
      'pricing_mode', r.pricing_mode));
  end loop;

  return jsonb_build_object(
    'competence', v_comp, 'resellers_total', v_total, 'resellers_active', v_ativos,
    'vehicles_total', v_veiculos, 'chips_total', v_chips, 'chips_active', v_chips_ativos,
    'chips_idle', v_sem_uso, 'amount_cents', v_apurado, 'rows', v_lista);
end $function$;