-- ============================================================================
-- "Não fazemos mais pedido desta linha"
--
-- A tela de Estoque já tinha o botão e o servidor chamava a RPC
-- `save_no_new_orders`, mas a função NUNCA existiu no banco. Todo clique dava
-- erro de função inexistente — o botão estava morto em produção.
--
-- A coluna existe nos dois níveis:
--   suppliers.no_new_orders          -> fornecedor inteiro
--   supplier_carriers.no_new_orders  -> só aquela operadora
--
-- Quando `carrier_id` é nulo, grava no fornecedor (vale para todas as
-- operadoras dele). Quando vem operadora, grava só nela — que é o caso do
-- Links Field dentro da Rastro Alerta: a Rastro continua comprando a 1NCE
-- Poliane, mas não compra mais Links Field.
--
-- O efeito no alerta: `stock_pairs_state` já lê essa coluna e devolve
-- `nao_pedir = true`, o que zera `precisa_aviso`. A linha sai do sino, do
-- e-mail e da lista de "abaixo do mínimo", mas os chips continuam contando.
-- ============================================================================

create or replace function public.save_no_new_orders(
  p_supplier_id uuid,
  p_carrier_id uuid,
  p_no_new_orders boolean,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_antes boolean;
begin
  if v_actor is null or not public.is_active_user(v_actor) then
    raise exception 'Acesso negado: usuário inativo ou sem sessão.'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'Fornecedor não encontrado.' using errcode = 'P0002';
  end if;

  if p_carrier_id is null then
    select no_new_orders into v_antes from public.suppliers where id = p_supplier_id;

    update public.suppliers
       set no_new_orders = coalesce(p_no_new_orders, false),
           updated_by = v_actor,
           updated_at = now()
     where id = p_supplier_id;
  else
    select no_new_orders into v_antes
      from public.supplier_carriers
     where supplier_id = p_supplier_id and carrier_id = p_carrier_id;

    insert into public.supplier_carriers (supplier_id, carrier_id, no_new_orders)
    values (p_supplier_id, p_carrier_id, coalesce(p_no_new_orders, false))
    on conflict (supplier_id, carrier_id)
    do update set no_new_orders = coalesce(excluded.no_new_orders, false);
  end if;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    v_actor,
    'fornecedor_sem_novos_pedidos',
    case when p_carrier_id is null then 'supplier' else 'supplier_carrier' end,
    p_supplier_id,
    jsonb_build_object('no_new_orders', v_antes),
    jsonb_build_object('carrier_id', p_carrier_id, 'no_new_orders', p_no_new_orders)
  );

  return jsonb_build_object('ok', true, 'no_new_orders', coalesce(p_no_new_orders, false));
end $function$;

revoke execute on function public.save_no_new_orders(uuid, uuid, boolean, uuid) from public, anon;
grant execute on function public.save_no_new_orders(uuid, uuid, boolean, uuid) to authenticated;

-- Links Field: não compramos mais esta linha. A Rastro Alerta continua
-- comprando normalmente a 1NCE Internacional Poliane.
select public.save_no_new_orders(
  (select id from public.suppliers where company_name = 'Rastro Alerta'),
  (select id from public.carriers where name = 'Links Field'),
  true, null);
