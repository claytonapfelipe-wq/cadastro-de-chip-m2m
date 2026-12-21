-- Snapshot de funções anteriores, para reversão controlada.

CREATE OR REPLACE FUNCTION public.close_reseller_invoice(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_os jsonb;
  v_tot int;
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  v_id := public.generate_reseller_invoice(p_reseller, p_competence);
  v_os := public.build_service_order(p_reseller, p_competence);
  v_tot := (v_os->>'total_cents')::int;

  update public.reseller_invoices set
    service_order = v_os,
    total_cents = v_tot,
    cancellation_cents = (v_os->'detalhe'->>'cancelamentos_cents')::int,
    cancellations = coalesce((v_os->'itens'->2->>'quantidade')::int, 0),
    substitutions = coalesce((v_os->'itens'->3->>'quantidade')::int, 0),
    closed_at = now(),
    closed_by = v_uid,
    updated_at = now()
  where id = v_id;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
  values (v_uid, 'fatura_fechada', 'fatura', v_id,
          jsonb_build_object('competencia', p_competence, 'total_cents', v_tot));

  return jsonb_build_object('ok', true, 'invoice', v_id, 'ordem_servico', v_os);
end $function$;

CREATE OR REPLACE FUNCTION public.generate_reseller_invoice(p_reseller uuid, p_competence text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  r public.resellers;
  v_ciclo jsonb;
  v_veh integer; v_chips integer; v_bruto integer;
  v_veic_cents integer; v_serv_cents integer; v_chip_cents integer; v_total integer;
  v_id uuid;
  v_existente public.reseller_invoices;
begin
  if not public.is_active_user(v_user) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  v_ciclo := public.reseller_cycle(p_competence);

  select * into r from public.resellers where id = p_reseller;
  if not found then
    raise exception 'Revendedor nao encontrado.' using errcode = 'P0002';
  end if;
  if not r.active then
    raise exception 'Revendedor inativo nao recebe fatura.' using errcode = '22023';
  end if;

  select * into v_existente from public.reseller_invoices
   where reseller_id = p_reseller and competence = p_competence;

  if found and v_existente.status = 'paga' then
    raise exception 'Fatura de % ja esta paga e nao pode ser refeita.', p_competence
      using errcode = '22023';
  end if;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_bruto := public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents);
  v_veic_cents := greatest(v_bruto, r.minimum_cents);

  select coalesce(sum(quantity * unit_cents), 0) into v_serv_cents
    from public.reseller_charges where reseller_id = p_reseller and active;

  -- todo chip vinculado é cobrado, menos cancelado e descartado
  v_chips := public.reseller_billed_chips(p_reseller);

  v_chip_cents := v_chips * r.chip_unit_cents;
  v_total := v_veic_cents + v_serv_cents + v_chip_cents;

  insert into public.reseller_invoices (
    reseller_id, competence, vehicles, chip_count, vehicles_cents,
    services_cents, chips_cents, total_cents, minimum_applied, breakdown,
    due_date, notes, created_by
  ) values (
    p_reseller, p_competence, v_veh, v_chips, v_veic_cents,
    v_serv_cents, v_chip_cents, v_total, v_bruto < r.minimum_cents,
    jsonb_build_object('band_cents', to_jsonb(r.band_cents), 'minimum_cents', r.minimum_cents,
                       'chip_unit_cents', r.chip_unit_cents, 'vehicles_raw_cents', v_bruto,
                       'pricing_mode', r.pricing_mode, 'vehicle_unit_cents', r.vehicle_unit_cents,
                       'chips_cobrados', v_chips),
    (v_ciclo ->> 'due_date')::date,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_user
  )
  on conflict (reseller_id, competence) do update set
    vehicles = excluded.vehicles, chip_count = excluded.chip_count,
    vehicles_cents = excluded.vehicles_cents, services_cents = excluded.services_cents,
    chips_cents = excluded.chips_cents, total_cents = excluded.total_cents,
    minimum_applied = excluded.minimum_applied, breakdown = excluded.breakdown,
    due_date = excluded.due_date,
    notes = coalesce(excluded.notes, public.reseller_invoices.notes),
    updated_at = now()
  returning id into v_id;

  return v_id;
end $function$;
