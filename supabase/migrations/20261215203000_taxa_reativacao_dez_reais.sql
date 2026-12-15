-- ============================================================================
-- Taxa de reativação: R$ 10,00 (pedido do dono, 15/12/2026)
--
-- Cancelamento continua R$ 15,00. São cobranças diferentes da operadora, então
-- ficam em campos separados na tabela de preço — mudar uma não mexe na outra.
-- ============================================================================

update public.price_table
   set reactivation_fee_cents = 1000
 where reactivation_fee_cents is distinct from 1000;

-- a tela de Preços passa a permitir editar a taxa de reativação
create or replace function public.save_price_table(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_ant jsonb; v_novo jsonb;
begin
  if v_uid is null or not public.is_active_admin(v_uid) then
    raise exception 'Apenas administradores editam a tabela de preço.' using errcode='42501';
  end if;
  select to_jsonb(t) into v_ant from public.price_table t where id = 1;

  update public.price_table set
    band_cents = coalesce((select array_agg((e)::int) from jsonb_array_elements_text(p_data->'band_cents') e), band_cents),
    band_through = coalesce((select array_agg(nullif(e,'null')::int) from jsonb_array_elements_text(p_data->'band_through') e), band_through),
    minimum_cents = coalesce((p_data->>'minimum_cents')::int, minimum_cents),
    chip_unit_cents = coalesce((p_data->>'chip_unit_cents')::int, chip_unit_cents),
    chip_cost_cents = coalesce((p_data->>'chip_cost_cents')::int, chip_cost_cents),
    cancellation_fee_cents = coalesce((p_data->>'cancellation_fee_cents')::int, cancellation_fee_cents),
    reactivation_fee_cents = coalesce((p_data->>'reactivation_fee_cents')::int, reactivation_fee_cents),
    base_vehicles = coalesce((p_data->>'base_vehicles')::int, base_vehicles),
    base_cents = coalesce((p_data->>'base_cents')::int, base_cents),
    notes = coalesce(nullif(btrim(p_data->>'notes'),''), notes),
    revision = revision + 1,
    updated_by = v_uid,
    updated_at = now()
  where id = 1;

  select to_jsonb(t) into v_novo from public.price_table t where id = 1;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_uid, 'tabela_preco_editada', 'tabela_preco', null, v_ant, v_novo);

  return v_novo;
end $function$;

revoke execute on function public.save_price_table(jsonb) from public, anon;
grant execute on function public.save_price_table(jsonb) to authenticated;
