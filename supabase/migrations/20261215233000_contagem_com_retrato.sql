-- Contagem fecha com o retrato do mês (15/12/2026)
--
-- O dono pediu: "ao adicionar veículos e salvar o sistema deve sempre salvar o
-- valor total, quantidade de veículos, quantidade e valores de chips e
-- serviços adicionais".
--
-- Antes, `save_reseller_count` recebia `p_chip_count` de fora (a tela podia
-- mandar qualquer número) e `add_reseller_movement` não gravava contagem
-- nenhuma — o total do mês ficava velho até alguém abrir o painel.
--
-- Agora existe UMA fonte do retrato: `reseller_count_snapshot`, que CONTA os
-- chips ativos do cadastro (nunca digitados) e grava junto veículos e valor,
-- chips e valor, serviços, cancelamentos e total. Todo caminho que mexe em
-- veículo ou chip fecha o retrato na mesma transação.

create or replace function public.reseller_count_snapshot(p_reseller uuid, p_competence text)
returns jsonb language plpgsql security definer set search_path = public
as $function$
declare
  r public.resellers;
  v_veh int; v_sub int; v_serv int; v_chips int; v_chipvalor int;
  v_canc int; v_taxa int; v_total int; v_det jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select * into r from public.resellers where id = p_reseller;
  if not found then raise exception 'Revendedor nao encontrado.' using errcode='P0002'; end if;

  v_veh := public.reseller_current_vehicles(p_reseller, p_competence);
  v_sub := greatest(public.reseller_vehicles_subtotal(v_veh, r.band_cents), r.minimum_cents);

  select coalesce(sum(quantity * unit_cents),0) into v_serv
    from public.reseller_charges where reseller_id = p_reseller and active;

  select count(*) into v_chips from public.chips
   where reseller_id = p_reseller and status = 'ativo';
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
    'minimo_aplicado', public.reseller_vehicles_subtotal(v_veh, r.band_cents) < r.minimum_cents,
    'minimo_cents', r.minimum_cents,
    'faixas', to_jsonb(r.band_cents),
    'chips_ativos', v_chips,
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

revoke all on function public.reseller_count_snapshot(uuid, text) from public, anon;
grant execute on function public.reseller_count_snapshot(uuid, text) to authenticated;

-- movimento de veiculo fecha a contagem automaticamente
create or replace function public.add_reseller_movement(
  p_reseller uuid, p_competence text, p_kind text, p_quantity integer,
  p_reason text default null, p_notes text default null
) returns integer language plpgsql security definer set search_path = public
as $function$
declare v_user uuid := auth.uid(); v_atual integer;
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
  if not exists (select 1 from public.resellers where id = p_reseller) then
    raise exception 'Revendedor nao encontrado.' using errcode = 'P0002';
  end if;

  v_atual := public.reseller_current_vehicles(p_reseller, p_competence);

  if p_kind = 'saida' and p_quantity > v_atual then
    raise exception 'Saida de % veiculos maior que o total atual (%).', p_quantity, v_atual
      using errcode = '22023';
  end if;

  insert into public.reseller_vehicle_movements
    (reseller_id, competence, kind, quantity, reason, notes, created_by)
  values (p_reseller, p_competence, p_kind, p_quantity,
     nullif(btrim(coalesce(p_reason, '')), ''),
     nullif(btrim(coalesce(p_notes, '')), ''),
     v_user);

  perform public.reseller_count_snapshot(p_reseller, p_competence);

  return v_atual + case when p_kind = 'entrada' then p_quantity else -p_quantity end;
end $function$;

revoke all on function public.add_reseller_movement(uuid, text, text, integer, text, text) from public, anon;
grant execute on function public.add_reseller_movement(uuid, text, text, integer, text, text) to authenticated;
