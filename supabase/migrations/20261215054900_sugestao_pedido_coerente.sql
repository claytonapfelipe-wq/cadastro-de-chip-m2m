-- ============================================================================
-- "Sugerido comprar" estava inflado e quebrava a conta
--
-- A regra era `greatest(minimo*2 - estoque, falta, 0)`. Resultado real na tela:
--
--   Claro Federal:  3 de 10  -> falta 7  -> sugeria comprar 17
--   Tim Federal:    9 de 10  -> falta 1  -> sugeria comprar 11
--
-- Comprar 17 para suprir uma falta de 7 não é sugestão, é erro de conta: o
-- número vinha do "estoque alvo dobrado", não da falta.
--
-- Nova regra: alvo = mínimo + metade do mínimo (arredondado para cima); a
-- sugestão é o que falta para chegar no alvo. Sem mínimo definido, 0 —
-- não há alvo de reposição.
--
--   Claro Federal: alvo 15 -> comprar 12
--   Tim Federal:   alvo 15 -> comprar  6
--   linha zerada:  alvo 15 -> comprar 15
-- ============================================================================

create or replace function public.stock_board()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_out jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'alert_key', p.alert_key,
      'supplier_id', p.supplier_id, 'supplier_name', p.supplier_name,
      'contact_name', p.contact_name, 'phone', p.phone, 'email', p.email,
      'carrier_id', p.carrier_id, 'carrier_name', p.carrier_name,
      'disponiveis', p.disponiveis, 'aguardando', p.aguardando,
      'estoque', p.estoque, 'inativas', p.inativas,
      'minimo', p.minimo,
      'minimo_proprio', (select sc.min_stock from public.supplier_carriers sc
                          where sc.supplier_id=p.supplier_id
                            and sc.carrier_id is not distinct from p.carrier_id),
      'minimo_herdado', (select sc.min_stock from public.supplier_carriers sc
                          where sc.supplier_id=p.supplier_id
                            and sc.carrier_id is not distinct from p.carrier_id) is null,
      'alerta_ligado', p.alerta_ligado,
      'nao_pedir', p.nao_pedir,
      'situacao', p.situacao,
      'falta', p.falta,
      'sugestao_pedido', case when p.minimo <= 0 then 0 else greatest(
        p.minimo + ceil(p.minimo / 2.0)::int - p.estoque,
        p.falta,
        0) end,
      'pedido_pendente', p.pedido_pendente,
      'ultimo_pedido', (select max(r.requested_at) from public.stock_requests r
                         where r.supplier_id=p.supplier_id
                           and r.carrier_id is not distinct from p.carrier_id
                           and r.cancelled_at is null)
    ) order by p.supplier_name, p.carrier_name), '[]'::jsonb)
    into v_out
    from public.stock_pairs_state() p;

  return jsonb_build_object(
    'rows', v_out,
    'resumo', jsonb_build_object(
      'disponiveis', (select coalesce(sum(disponiveis),0) from public.stock_pairs_state()),
      'aguardando',  (select coalesce(sum(aguardando),0)  from public.stock_pairs_state()),
      'estoque',     (select coalesce(sum(estoque),0)     from public.stock_pairs_state()),
      'inativas',    (select coalesce(sum(inativas),0)    from public.stock_pairs_state()),
      'abaixo',      (select count(*) from public.stock_pairs_state() where situacao in ('abaixo','zerado') and alerta_ligado),
      'zerados',     (select count(*) from public.stock_pairs_state() where situacao='zerado' and alerta_ligado),
      'sem_pedido',  (select count(*) from public.stock_pairs_state() where nao_pedir),
      'pares',       (select count(*) from public.stock_pairs_state() where estoque > 0)
    ));
end $function$;

revoke execute on function public.stock_board() from public, anon;
grant execute on function public.stock_board() to authenticated;
