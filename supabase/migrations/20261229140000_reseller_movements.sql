CREATE OR REPLACE FUNCTION public.reseller_detail(p_reseller uuid, p_competence text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_comp text := coalesce(p_competence, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'));
  r public.resellers;
  v_veh integer; v_entradas integer; v_saidas integer;
  v_sub integer; v_servicos integer; v_chips integer; v_chips_valor integer;
  v_total integer; v_chip_sum jsonb; v_bruto integer;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select * into r from public.resellers where id = p_reseller;
  if not found then
    raise exception 'Revendedor nao encontrado.' using errcode = 'P0002';
  end if;

  select coalesce(sum(quantity) filter (where kind = 'entrada'), 0),
         coalesce(sum(quantity) filter (where kind = 'saida'), 0)
  into v_entradas, v_saidas
  from public.reseller_vehicle_movements
  where reseller_id = p_reseller and competence = v_comp;

  v_veh := public.reseller_current_vehicles(p_reseller, v_comp);
  v_bruto := public.reseller_vehicles_raw(v_veh, r.band_cents, r.pricing_mode, r.vehicle_unit_cents);
  v_sub := greatest(v_bruto, r.minimum_cents);

  select coalesce(sum(quantity * unit_cents), 0) into v_servicos
    from public.reseller_charges where reseller_id = p_reseller and active;

  v_chip_sum := public.reseller_chip_summary(p_reseller, v_comp);
  -- cobra TODO chip vinculado, menos cancelado e descartado
  v_chips := public.reseller_billed_chips(p_reseller);
  v_chips_valor := v_chips * r.chip_unit_cents;
  v_total := v_sub + v_servicos + v_chips_valor;

  return jsonb_build_object(
    'id', r.id, 'name', coalesce(r.trade_name, r.legal_name, r.name),
    'legal_name', r.legal_name, 'active', r.active, 'competence', v_comp,
    'previous_invoiced', (select i.vehicles from public.reseller_invoices i where i.reseller_id=r.id
      and i.competence=to_char((v_comp||'-01')::date-interval '1 month','YYYY-MM')),
    'locked_through', (select max(i.competence) from public.reseller_invoices i
      where i.reseller_id=r.id and i.competence>=v_comp),
    'invoiced_vehicles', (select i.vehicles from public.reseller_invoices i where i.reseller_id=r.id and i.competence=v_comp),
    'base_vehicles', r.base_vehicles, 'vehicles', v_veh,
    'entered_month', v_entradas, 'left_month', v_saidas,
    'vehicles_cents', v_sub, 'minimum_applied', v_bruto < r.minimum_cents,
    'pricing_mode', r.pricing_mode, 'vehicle_unit_cents', r.vehicle_unit_cents,
    'services_cents', v_servicos, 'chips', v_chip_sum, 'chips_cents', v_chips_valor,
    'total_cents', v_total, 'fine_percent', r.fine_percent,
    'interest_percent_month', r.interest_percent_month);
end $function$;
CREATE OR REPLACE FUNCTION public.add_reseller_movement(p_reseller uuid, p_competence text, p_kind text, p_quantity integer, p_reason text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_user uuid := auth.uid(); v_atual integer;
  saved public.reseller_vehicle_counts;
  raw_price int;
  amount int;
  qty int;
  delta int;
begin
  if not public.is_active_user(v_user) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if p_kind not in ('entrada', 'saida') then
    raise exception 'Informe entrada ou saida.' using errcode = '22023';
  end if;
  if p_competence !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Competencia invalida.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Informe uma quantidade maior que zero.' using errcode = '22023';
  end if;
  perform 1 from public.resellers where id=p_reseller for update;
  if not found then
    raise exception 'Revendedor nao encontrado.' using errcode = 'P0002';
  end if;

  if exists(select from public.reseller_invoices where reseller_id=p_reseller and competence>=p_competence) then
    raise exception 'Este lançamento afetaria uma competência faturada. Selecione um mês após o último fechamento.' using errcode='22023';
  end if;
  v_atual := public.reseller_current_vehicles(p_reseller, p_competence);

  if p_kind = 'saida' and p_quantity > v_atual then
    raise exception 'Saida de % veiculos maior que o total atual (%).', p_quantity, v_atual
      using errcode = '22023';
  end if;

  if p_kind='saida' and exists (
    select from (
      select v_atual + sum(sum(case when kind='entrada' then quantity else -quantity end))
        over(order by competence) as balance
      from public.reseller_vehicle_movements where reseller_id=p_reseller and competence>p_competence
      group by competence
    ) balances where balance<p_quantity
  ) then
    raise exception 'Esta saída deixaria um mês posterior com saldo negativo.' using errcode='22023';
  end if;
  insert into public.reseller_vehicle_movements
    (reseller_id, competence, kind, quantity, reason, notes, created_by)
  values (p_reseller, p_competence, p_kind, p_quantity,
     nullif(btrim(coalesce(p_reason, '')), ''),
     nullif(btrim(coalesce(p_notes, '')), ''),
     v_user);

  -- O dono pediu: ao salvar o movimento, o total do mes e gravado junto.
  -- Assim a contagem nunca fica velha em relacao ao cadastro.
  perform public.reseller_count_snapshot(p_reseller, p_competence);

  -- Reprice only the vehicle component of subsequent automatic, unissued counts.
  for saved in select * from public.reseller_vehicle_counts where reseller_id=p_reseller
      and competence>p_competence order by competence for update loop
    if not (saved.breakdown ?& array['valor_veiculos_cents','faixas','modo_preco','minimo_cents','valor_unitario_placa_cents']) then
      raise exception 'Confira a contagem manual de % antes de lançar em mês anterior.',saved.competence using errcode='22023';
    end if;
    qty:=public.reseller_current_vehicles(p_reseller,saved.competence);
    raw_price:=public.reseller_vehicles_raw(qty,
      array(select jsonb_array_elements_text(saved.breakdown->'faixas')::int),
      saved.breakdown->>'modo_preco',(saved.breakdown->>'valor_unitario_placa_cents')::int);
    amount:=greatest(raw_price,(saved.breakdown->>'minimo_cents')::int);
    delta:=amount-(saved.breakdown->>'valor_veiculos_cents')::int;
    update public.reseller_vehicle_counts set vehicles=qty, calculated_cents=calculated_cents+delta,
      breakdown=breakdown||jsonb_build_object('veiculos',qty,'valor_veiculos_cents',amount,
        'minimo_aplicado',amount>raw_price,'total_cents',calculated_cents+delta)
      where reseller_id=p_reseller and competence=saved.competence;
  end loop;
  return v_atual + case when p_kind = 'entrada' then p_quantity else -p_quantity end;
end $function$;

create function public.confirm_reseller_movement(p_reseller uuid,p_competence text,p_kind text,
 p_quantity int,p_reason text,p_notes text,p_expected int)
returns int language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 perform 1 from public.resellers where id=p_reseller for update;
 if public.reseller_current_vehicles(p_reseller,p_competence) is distinct from p_expected then
   raise exception 'Saldo alterado. Confira a quantidade e confirme novamente.' using errcode='40001';
 end if;
 return public.add_reseller_movement(p_reseller,p_competence,p_kind,p_quantity,p_reason,p_notes);
end $$;
revoke all on function public.confirm_reseller_movement(uuid,text,text,int,text,text,int) from public,anon;
grant execute on function public.confirm_reseller_movement(uuid,text,text,int,text,text,int) to authenticated;
notify pgrst,'reload schema';
