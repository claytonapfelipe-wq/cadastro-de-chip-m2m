-- Funções originais de fechamento e snapshot.
CREATE OR REPLACE FUNCTION public.close_reseller_competence(p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_ciclo jsonb;
  v_geradas integer := 0; v_puladas integer := 0; v_total integer := 0;
  r record; v_id uuid; v_valor integer;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  v_ciclo := public.reseller_cycle(p_competence);
  FOR r IN SELECT id FROM public.resellers WHERE active ORDER BY name LOOP
    BEGIN
      v_id := public.generate_reseller_invoice(r.id, p_competence, NULL);
      SELECT total_cents INTO v_valor FROM public.reseller_invoices WHERE id = v_id;
      v_geradas := v_geradas + 1;
      v_total := v_total + coalesce(v_valor, 0);
    EXCEPTION WHEN SQLSTATE '22023' THEN
      v_puladas := v_puladas + 1;
    END;
  END LOOP;
  RETURN jsonb_build_object('competence', p_competence, 'generated', v_geradas,
    'skipped_paid', v_puladas, 'total_cents', v_total, 'due_date', v_ciclo ->> 'due_date');
END $function$


CREATE OR REPLACE FUNCTION public.reseller_count_snapshot(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.resellers;
  v_veh int; v_sub int; v_serv int; v_chips int; v_chipvalor int;
  v_canc int; v_taxa int; v_total int; v_det jsonb; v_bruto int;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select * into r from public.resellers where id = p_reseller;
  if not found then raise exception 'Revendedor nao encontrado.' using errcode='P0002'; end if;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_bruto := public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents);
  v_sub := greatest(v_bruto, r.minimum_cents);

  select coalesce(sum(quantity * unit_cents),0) into v_serv
    from public.reseller_charges where reseller_id = p_reseller and active;

  -- chips: todo vinculado, menos cancelado e descartado
  v_chips := public.reseller_billed_chips(p_reseller);
  v_chipvalor := v_chips * r.chip_unit_cents;

  select count(*), coalesce(sum(coalesce(cancellation_fee_cents,0)),0) into v_canc, v_taxa
    from public.chips
   where reseller_id = p_reseller
     and (status in ('cancelado','em_cancelamento','reativacao_solicitada','descartado')
          or cancellation_sent_at is not null)
     and coalesce(cancellation_sent_at, cancellation_effective_at, updated_at) >= (p_competence||'-01')::date
     and coalesce(cancellation_sent_at, cancellation_effective_at, updated_at) < ((p_competence||'-01')::date + interval '1 month');

  v_total := v_sub + v_serv + v_chipvalor + v_taxa;

  v_det := jsonb_build_object(
    'veiculos', v_veh,
    'valor_veiculos_cents', v_sub,
    'minimo_aplicado', v_bruto < r.minimum_cents,
    'minimo_cents', r.minimum_cents,
    'faixas', to_jsonb(r.band_cents),
    'modo_preco', r.pricing_mode,
    'valor_unitario_placa_cents', r.vehicle_unit_cents,
    'chips_cobrados', v_chips,
    'valor_unitario_chip_cents', r.chip_unit_cents,
    'valor_chips_cents', v_chipvalor,
    'servicos_cents', v_serv,
    'cancelamentos', v_canc,
    'valor_cancelamentos_cents', v_taxa,
    'total_cents', v_total,
    'conferido_em', now());

  insert into public.reseller_vehicle_counts
    (reseller_id, competence, vehicles, chip_count, calculated_cents, breakdown, notes, created_by)
  values (p_reseller, p_competence, v_veh, v_chips, v_total, v_det, null, auth.uid())
  on conflict (reseller_id, competence) do update set
    vehicles = excluded.vehicles,
    chip_count = excluded.chip_count,
    calculated_cents = excluded.calculated_cents,
    breakdown = excluded.breakdown;

  return v_det;
end $function$;