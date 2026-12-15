-- ============================================================================
-- Dashboard de cancelamentos + aba de Reativação (pedido do dono, 15/12/2026)
--
-- 1. cancelamentos_painel()      -> os números do topo da aba de cancelamentos
-- 2. pedido_linhas(batch)        -> linha, ICCID e quando conferir, por pedido
-- 3. linhas_em_cancelamento()    -> as 88 linhas que vieram da importação,
--                                   com o prazo de conferência de cada uma
-- 4. linhas_para_reativar()      -> toda linha cancelada, com revision para o
--                                   diálogo de ação
--
-- Regra do dono: linha cancelada fica disponível para reativar; indo para
-- descarte, sai de reativação e dos ativos. Linha substituída NÃO entra em
-- reativação (foi trocada por outra).
-- ============================================================================

create or replace function public.cancelamentos_painel()
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_res jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select jsonb_build_object(
    'aguardando_cancelamento', count(*) filter (where status = 'em_cancelamento'),
    'aguardando_prazo_vencido', count(*) filter (
      where status = 'em_cancelamento'
        and cancellation_sent_at is not null
        and public.business_deadline(cancellation_sent_at, 72) < now()),
    'aguardando_no_prazo', count(*) filter (
      where status = 'em_cancelamento'
        and (cancellation_sent_at is null
             or public.business_deadline(cancellation_sent_at, 72) >= now())),
    'canceladas', count(*) filter (where status = 'cancelado'),
    'canceladas_hoje', count(*) filter (
      where status = 'cancelado'
        and (cancellation_effective_at at time zone 'America/Sao_Paulo')::date
            = (now() at time zone 'America/Sao_Paulo')::date),
    'canceladas_30d', count(*) filter (
      where status = 'cancelado'
        and cancellation_effective_at > now() - interval '30 days'),
    'pendentes_ativacao', count(*) filter (where status = 'aguardando_ativacao'),
    'pendentes_ativacao_prazo_vencido', count(*) filter (
      where status = 'aguardando_ativacao'
        and activation_deadline is not null and activation_deadline < current_date),
    'pendentes_ativacao_proximas', count(*) filter (
      where status = 'aguardando_ativacao'
        and activation_deadline between current_date and current_date + 7),
    'reativacao_solicitada', count(*) filter (where status = 'reativacao_solicitada'),
    'disponiveis_reativacao', count(*) filter (
      where status = 'cancelado' and exit_kind is distinct from 'substituicao'),
    'reativadas', count(*) filter (where coalesce(reactivation_fee_cents, 0) > 0),
    'inativas', count(*) filter (where status = 'inativo'),
    'descartadas', count(*) filter (where status = 'descartado')
  ) into v_res
  from public.chips;

  v_res := v_res || (
    select jsonb_build_object(
      'pedidos', count(*),
      'pedidos_com_linha_pendente', count(*) filter (where tem_pendente),
      'linhas_em_pedido', coalesce(sum(total_lines), 0))
    from (
      select b.id, b.total_lines,
             exists(select 1 from public.chips c
                     where c.cancellation_batch_id = b.id
                       and c.status = 'em_cancelamento') as tem_pendente
      from public.cancellation_batches b
    ) x
  );

  return v_res;
end $function$;

revoke execute on function public.cancelamentos_painel() from public, anon;
grant execute on function public.cancelamentos_painel() to authenticated;

create or replace function public.pedido_linhas(p_batch uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_res jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn, 'status', c.status,
      'status_label', case c.status
        when 'em_cancelamento' then 'Aguardando o fornecedor'
        when 'cancelado' then 'Cancelado'
        when 'reativacao_solicitada' then 'Reativação pedida'
        when 'ativo' then 'Voltou a funcionar'
        else c.status::text end,
      'sent_at', c.cancellation_sent_at,
      -- quando é para conferir novamente: 72h em dia útil
      'conferir_em', case when c.status = 'em_cancelamento'
                          then public.business_deadline(c.cancellation_sent_at, 72) end,
      'ja_podia_conferir', (c.status = 'em_cancelamento'
                            and c.cancellation_sent_at is not null
                            and public.business_deadline(c.cancellation_sent_at, 72) < now()),
      'conferido_em', c.cancellation_effective_at
    ) order by c.cancellation_sent_at, c.iccid)
  , '[]'::jsonb) into v_res
  from public.chips c
  where c.cancellation_batch_id = p_batch;

  return v_res;
end $function$;

revoke execute on function public.pedido_linhas(uuid) from public, anon;
grant execute on function public.pedido_linhas(uuid) to authenticated;

create or replace function public.linhas_em_cancelamento(p_limite int default 500)
returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn,
      'fornecedor', s.company_name, 'operadora', ca.name,
      'sent_at', c.cancellation_sent_at,
      'conferir_em', public.business_deadline(c.cancellation_sent_at, 72),
      'ja_podia_conferir', (c.cancellation_sent_at is not null
                            and public.business_deadline(c.cancellation_sent_at, 72) < now()),
      'dias_esperando', greatest(0, extract(day from now() - c.cancellation_sent_at)::int)
    ) order by c.cancellation_sent_at, c.iccid), '[]'::jsonb)
  from (
    select * from public.chips
     where status = 'em_cancelamento'
     order by cancellation_sent_at, iccid
     limit greatest(1, least(2000, p_limite))
  ) c
  join public.suppliers s on s.id = c.supplier_id
  join public.carriers ca on ca.id = c.carrier_id
  where public.is_active_user(auth.uid());
$function$;

revoke execute on function public.linhas_em_cancelamento(int) from public, anon;
grant execute on function public.linhas_em_cancelamento(int) to authenticated;

create or replace function public.linhas_para_reativar(p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_q text := left(coalesce(p_data->>'q',''), 100);
  v_sup uuid := nullif(p_data->>'supplier','')::uuid;
  v_pg int := greatest(0, coalesce((p_data->>'page')::int, 0));
  v_rows jsonb;
  v_total int;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  with base as (
    select c.id, c.revision, c.iccid, c.msisdn, c.imei, c.status,
           c.cancellation_effective_at, c.reactivation_requested_at,
           c.cancellation_fee_cents, c.reactivation_fee_cents,
           c.cost_cents, c.sale_cents, c.exit_kind,
           s.company_name as fornecedor, ca.name as operadora,
           cu.name as ultimo_cliente,
           (c.status = 'reativacao_solicitada') as pedido_feito,
           greatest(0, extract(day from now() - c.cancellation_effective_at)::int) as dias_cancelado
    from public.chips c
    join public.suppliers s on s.id = c.supplier_id
    join public.carriers ca on ca.id = c.carrier_id
    left join public.customers cu on cu.id = c.client_id
    where c.exit_kind is distinct from 'substituicao'
      and c.status in ('cancelado','reativacao_solicitada')
      and (v_sup is null or c.supplier_id = v_sup)
      and (v_q = '' or position(lower(v_q) in lower(
             coalesce(c.msisdn,'') || ' ' || c.iccid || ' ' || coalesce(c.imei,'')
             || ' ' || coalesce(cu.name,''))) > 0)
  ),
  pagina as (
    select * from base
     order by pedido_feito desc, dias_cancelado desc, iccid
     limit 25 offset v_pg * 25
  )
  select coalesce((select jsonb_agg(to_jsonb(p)) from pagina p), '[]'::jsonb),
         (select count(*) from base)
    into v_rows, v_total;

  return jsonb_build_object(
    'rows', v_rows, 'total', v_total, 'page', v_pg, 'pageSize', 25,
    'counts', (
      select jsonb_build_object(
        'disponiveis', count(*) filter (where status = 'cancelado'),
        'pedidas', count(*) filter (where status = 'reativacao_solicitada'))
      from public.chips
      where exit_kind is distinct from 'substituicao'
        and status in ('cancelado','reativacao_solicitada')
    ),
    'custo_reativar_cents', (
      select count(*) * coalesce((select reactivation_fee_cents from public.price_table limit 1), 1500)
      from public.chips where status = 'cancelado' and exit_kind is distinct from 'substituicao'
    )
  );
end $function$;

revoke execute on function public.linhas_para_reativar(jsonb) from public, anon;
grant execute on function public.linhas_para_reativar(jsonb) to authenticated;
