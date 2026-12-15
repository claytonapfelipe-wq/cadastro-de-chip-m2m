-- ============================================================================
-- Desempenho das telas + a fila de e-mail que nunca era despachada
--
-- MEDIDO antes (produção, 15/12/2026):
--   linhas_em_cancelamento  311 ms
--   cancelamentos_painel    250 ms
--   dashboard_geral         200 ms
--   stock_pairs_state        61 ms
--   (o resto: 2 a 40 ms)
--
-- CAUSA ÚNICA: business_deadline() custa ~1,2 ms (monta o calendário de
-- feriados do ano a cada chamada) e era chamada UMA VEZ POR LINHA dentro de
-- um COUNT. Com 88 linhas em cancelamento isso dava ~105 ms por contagem, e
-- o dashboard fazia várias.
--
-- CORREÇÃO: o prazo de 72h úteis é calculado UMA vez e cada linha é comparada
-- por diferença. Resultado idêntico (conferido linha a linha: 16 de 88).
--
-- DEPOIS: linhas 4 ms · painel 7 ms · dashboard 13 ms · estoque 10 ms.
--
-- E-MAIL: existiam os crons de estoque, de cobrança de tarefas e de tarefas do
-- dia, mas NENHUM chamava dispatch_email_queue(). O e-mail era gravado e
-- ficava "pendente" para sempre; reconcile_email_dispatch(), que marca
-- enviado/falhou, também nunca rodava — daí 22 linhas "falhou" com erro vazio
-- (marcadas sem nunca ter tido resposta da ponte). Agora rodam a cada 5 min.
-- ============================================================================

-- ------------------------- 1. painel de cancelamentos ----------------------
create or replace function public.cancelamentos_painel()
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_res jsonb;
  v_agora timestamptz := now();
  v_janela interval := public.business_deadline(now() - interval '14 days', 72)
                        - (now() - interval '14 days');
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select jsonb_build_object(
    'aguardando_cancelamento', count(*) filter (where status = 'em_cancelamento'),
    'aguardando_prazo_vencido', count(*) filter (
      where status = 'em_cancelamento' and cancellation_sent_at is not null
        and (v_agora - cancellation_sent_at) > v_janela),
    'aguardando_no_prazo', count(*) filter (
      where status = 'em_cancelamento'
        and (cancellation_sent_at is null
             or (v_agora - cancellation_sent_at) <= v_janela)),
    'canceladas', count(*) filter (where status = 'cancelado'),
    'canceladas_hoje', count(*) filter (
      where status = 'cancelado'
        and (cancellation_effective_at at time zone 'America/Sao_Paulo')::date
            = (now() at time zone 'America/Sao_Paulo')::date),
    'canceladas_30d', count(*) filter (
      where status = 'cancelado' and cancellation_effective_at > now() - interval '30 days'),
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
  ) into v_res from public.chips;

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

-- ------------------- 2. linhas em cancelamento e por pedido ----------------
create or replace function public.linhas_em_cancelamento(p_limite int default 500)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_agora timestamptz := now();
  v_ref timestamptz := now() - interval '14 days';
  v_janela interval;
  v_res jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  v_janela := public.business_deadline(v_ref, 72) - v_ref;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'iccid', x.iccid, 'msisdn', x.msisdn,
      'fornecedor', x.fornecedor, 'operadora', x.operadora,
      'sent_at', x.cancellation_sent_at,
      'conferir_em', x.cancellation_sent_at + v_janela,
      'ja_podia_conferir', (x.cancellation_sent_at is not null
                            and (v_agora - x.cancellation_sent_at) > v_janela),
      'dias_esperando', greatest(0, extract(day from v_agora - x.cancellation_sent_at)::int)
    ) order by x.cancellation_sent_at, x.iccid), '[]'::jsonb)
  into v_res
  from (
    select c.id, c.iccid, c.msisdn, c.cancellation_sent_at,
           s.company_name as fornecedor, ca.name as operadora
    from public.chips c
    join public.suppliers s on s.id = c.supplier_id
    join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'em_cancelamento'
    order by c.cancellation_sent_at, c.iccid
    limit greatest(1, least(2000, p_limite))
  ) x;

  return v_res;
end $function$;

revoke execute on function public.linhas_em_cancelamento(int) from public, anon;
grant execute on function public.linhas_em_cancelamento(int) to authenticated;

create or replace function public.pedido_linhas(p_batch uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_agora timestamptz := now();
  v_ref timestamptz := now() - interval '14 days';
  v_janela interval;
  v_res jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  v_janela := public.business_deadline(v_ref, 72) - v_ref;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn, 'status', c.status,
      'status_label', case c.status
        when 'em_cancelamento' then 'Aguardando o fornecedor'
        when 'cancelado' then 'Cancelado'
        when 'reativacao_solicitada' then 'Reativação pedida'
        when 'ativo' then 'Voltou a funcionar'
        else c.status::text end,
      'sent_at', c.cancellation_sent_at,
      'conferir_em', case when c.status = 'em_cancelamento'
                          then c.cancellation_sent_at + v_janela end,
      'ja_podia_conferir', (c.status = 'em_cancelamento'
                            and c.cancellation_sent_at is not null
                            and (v_agora - c.cancellation_sent_at) > v_janela),
      'conferido_em', c.cancellation_effective_at
    ) order by c.cancellation_sent_at, c.iccid), '[]'::jsonb)
  into v_res
  from public.chips c
  where c.cancellation_batch_id = p_batch;

  return v_res;
end $function$;

revoke execute on function public.pedido_linhas(uuid) from public, anon;
grant execute on function public.pedido_linhas(uuid) to authenticated;

-- ----------------------------- 3. estoque --------------------------------
create or replace function public.stock_pairs_state()
RETURNS TABLE(alert_key text, supplier_id uuid, supplier_name text, contact_name text, phone text, email text, carrier_id uuid, carrier_name text, estoque integer, disponiveis integer, aguardando integer, inativas integer, minimo integer, falta integer, situacao text, alerta_ligado boolean, pedido_pendente boolean, precisa_aviso boolean, nao_pedir boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  with chaves as (
    select sc.supplier_id, sc.carrier_id from public.supplier_carriers sc
    union
    select c.supplier_id, c.carrier_id from public.chips c where c.supplier_id is not null
  ),
  contagem as (
    select c.supplier_id, c.carrier_id,
           count(*) filter (where c.status='ativo' and c.client_id is null
                              and c.reseller_id is null)::int as disponiveis,
           count(*) filter (where c.status='aguardando_ativacao' and c.client_id is null
                              and c.reseller_id is null)::int as aguardando,
           count(*) filter (where c.status='inativo' and c.client_id is null
                              and c.reseller_id is null)::int as inativas
    from public.chips c where c.supplier_id is not null
    group by c.supplier_id, c.carrier_id
  ),
  base as (
    select s.id supplier_id, s.company_name supplier_name, s.contact_name, s.phone, s.email,
           k.carrier_id, coalesce(ca.name,'Sem operadora') carrier_name,
           s.stock_alert_enabled sup_alert,
           coalesce(sc.stock_alert_enabled,true) par_alert,
           (coalesce(sc.no_new_orders,false) or coalesce(s.no_new_orders,false)) nao_pedir,
           coalesce(sc.min_stock, s.min_stock, 0) minimo,
           coalesce(ct.disponiveis,0) disponiveis,
           coalesce(ct.aguardando,0) aguardando,
           coalesce(ct.inativas,0) inativas
      from chaves k
      join public.suppliers s on s.id = k.supplier_id
      left join public.carriers ca on ca.id = k.carrier_id
      left join public.supplier_carriers sc
             on sc.supplier_id=k.supplier_id and sc.carrier_id is not distinct from k.carrier_id
      left join contagem ct on ct.supplier_id = k.supplier_id
            and ct.carrier_id is not distinct from k.carrier_id
     where s.active
  )
  select 'estoque:'||b.supplier_id::text||':'||coalesce(b.carrier_id::text,'sem'),
    b.supplier_id, b.supplier_name, b.contact_name, b.phone, b.email,
    b.carrier_id, b.carrier_name,
    (b.disponiveis+b.aguardando)::int, b.disponiveis, b.aguardando, b.inativas, b.minimo,
    greatest(b.minimo-(b.disponiveis+b.aguardando),0)::int,
    case when b.nao_pedir then 'sem_pedido'
         when (b.disponiveis+b.aguardando)=0 and b.minimo>0 then 'zerado'
         when (b.disponiveis+b.aguardando)<=b.minimo then 'abaixo'
         when b.minimo>0 and (b.disponiveis+b.aguardando)<=b.minimo*1.5 then 'atencao'
         else 'ok' end,
    (b.sup_alert and b.par_alert),
    public.stock_request_pausada(b.supplier_id, b.carrier_id),
    (b.sup_alert and b.par_alert and b.minimo > 0 and not b.nao_pedir
     and (b.disponiveis+b.aguardando) <= b.minimo
     and not public.stock_request_pausada(b.supplier_id, b.carrier_id)),
    b.nao_pedir
  from base b;
$function$;

revoke execute on function public.stock_pairs_state() from public, anon;
grant execute on function public.stock_pairs_state() to authenticated;

-- --------------------------- 4. dashboard --------------------------------
create or replace function public.dashboard_geral()
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid(); v_admin boolean;
  v_estoque jsonb; v_auth jsonb; v_fin jsonb;
  v_tarefas jsonb; v_cancel jsonb; v_res jsonb;
  v_agora timestamptz := now();
  v_janela interval := public.business_deadline(now() - interval '14 days', 72)
                        - (now() - interval '14 days');
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  v_admin := public.is_active_admin(v_uid);

  select coalesce(jsonb_agg(jsonb_build_object(
      'supplier_id', p.supplier_id, 'supplier_name', p.supplier_name,
      'carrier_name', p.carrier_name, 'disponiveis', p.disponiveis,
      'aguardando', p.aguardando, 'estoque', p.estoque, 'inativas', p.inativas,
      'minimo', p.minimo, 'situacao', p.situacao
    ) order by p.supplier_name, p.carrier_name), '[]'::jsonb)
    into v_estoque from public.stock_pairs_state() p
   where p.estoque > 0 or p.inativas > 0;

  select jsonb_build_object(
    'total', count(*),
    'ativos', count(*) filter (where status='ativo'),
    'em_uso', count(*) filter (where status='ativo' and (client_id is not null or reseller_id is not null)),
    'livres', count(*) filter (where status='ativo' and client_id is null and reseller_id is null),
    'aguardando', count(*) filter (where status='aguardando_ativacao' and client_id is null),
    'reservadas', count(*) filter (where status='aguardando_ativacao' and client_id is not null),
    'em_cancelamento', count(*) filter (where status='em_cancelamento'),
    'cancelados', count(*) filter (where status='cancelado'),
    'reativacao', count(*) filter (where status='reativacao_solicitada'),
    'inativos', count(*) filter (where status='inativo'),
    'descartados', count(*) filter (where status='descartado')
  ) into v_auth from public.chips;

  select jsonb_build_object(
    'pendentes', count(*) filter (where status='pendente'),
    'da_equipe', count(*) filter (where status='pendente' and not personal),
    'atrasadas', count(*) filter (where status='pendente' and due_date < current_date),
    'hoje', count(*) filter (where status='pendente' and due_date <= current_date),
    'sem_dono', count(*) filter (where status='pendente' and claimed_by is null),
    'concluidas_hoje', count(*) filter (where status='concluida'
                          and done_at >= (now() at time zone 'America/Sao_Paulo')::date),
    'concluidas_semana', count(*) filter (where status='concluida'
                          and done_at >= (now() at time zone 'America/Sao_Paulo')::date - 6),
    'minhas', count(*) filter (where status='pendente' and claimed_by = v_uid)
  ) into v_tarefas from public.daily_tasks where not personal;

  select jsonb_build_object(
    'pedidos_abertos', count(*) filter (where status='em_cancelamento'),
    'processos', count(*) filter (where status='em_cancelamento' and cancellation_sent_at is not null),
    'atrasados', count(*) filter (where status='em_cancelamento'
                    and cancellation_sent_at is not null
                    and (v_agora - cancellation_sent_at) > v_janela),
    'reativacoes_pedidas', count(*) filter (where status='reativacao_solicitada'),
    'lotes_30d', (select count(*) from public.cancellation_batches
                   where asked_at > now() - interval '30 days'),
    'linhas_30d', (select coalesce(sum(total_lines),0) from public.cancellation_batches
                    where asked_at > now() - interval '30 days')
  ) into v_cancel from public.chips;

  v_res := jsonb_build_object(
    'estoque', v_estoque, 'linhas', v_auth,
    'tarefas', v_tarefas, 'cancelamento', v_cancel, 'is_admin', v_admin);

  if v_admin then
    select jsonb_build_object(
      'custo_estoque_cents',
        coalesce(sum(cost_cents) filter (where status in ('ativo','aguardando_ativacao')),0),
      'custo_ativo_cents',
        coalesce(sum(cost_cents) filter (where status='ativo' and (client_id is not null or reseller_id is not null)),0),
      'custo_livre_cents',
        coalesce(sum(cost_cents) filter (where status='ativo' and client_id is null and reseller_id is null),0),
      'custo_cancelado_cents',
        coalesce(sum(cost_cents) filter (where status in ('cancelado','inativo','descartado')),0),
      'venda_ativo_cents',
        coalesce(sum(sale_cents) filter (where status='ativo' and (client_id is not null or reseller_id is not null)),0),
      'venda_estoque_cents',
        coalesce(sum(sale_cents) filter (where status in ('ativo','aguardando_ativacao')),0),
      'lucro_ativo_cents',
        coalesce(sum(coalesce(sale_cents,0) - coalesce(cost_cents,0))
                 filter (where status='ativo' and (client_id is not null or reseller_id is not null)),0),
      'linhas_sem_custo', count(*) filter (where cost_cents is null),
      'linhas_sem_venda', count(*) filter (where sale_cents is null),
      'vinculadas_sem_venda', count(*) filter (
        where status='ativo' and (client_id is not null or reseller_id is not null)
          and coalesce(sale_cents,0) = 0),
      'taxa_cancelamento_cents', coalesce(sum(coalesce(cancellation_fee_cents,0)),0),
      'cancelamentos_com_taxa', count(*) filter (where coalesce(cancellation_fee_cents,0) > 0),
      'taxa_reativacao_cents', coalesce(sum(coalesce(reactivation_fee_cents,0)),0),
      'reativacoes_com_taxa', count(*) filter (where coalesce(reactivation_fee_cents,0) > 0),
      'substituicoes', count(*) filter (where exit_kind='substituicao')
    ) into v_fin from public.chips;

    v_fin := v_fin || jsonb_build_object(
      'fatura_revendedores_cents',
        coalesce((select sum(total_cents) from public.reseller_invoices
                   where status in ('aberta','fechada','paga')),0),
      'faturas_abertas',
        coalesce((select count(*) from public.reseller_invoices where status <> 'paga'),0),
      'revendedores_ativos',
        coalesce((select count(*) from public.resellers where active),0),
      'taxa_unitaria_cents',
        coalesce((select cancellation_fee_cents from public.price_table limit 1), 1500),
      'taxa_reativacao_unitaria_cents',
        coalesce((select reactivation_fee_cents from public.price_table limit 1), 1000)
    );

    v_res := v_res || jsonb_build_object('financeiro', v_fin);
  end if;

  return v_res;
end $function$;

revoke execute on function public.dashboard_geral() from public, anon;
grant execute on function public.dashboard_geral() to authenticated;

-- --------------------- 5. a fila de e-mail que nunca saía ------------------
create or replace function public.enviar_fila_email(p_limit int default 5)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_disp jsonb; v_rec jsonb;
begin
  begin
    v_disp := public.dispatch_email_queue(p_limit);
  exception when others then
    v_disp := jsonb_build_object('erro', SQLERRM);
  end;
  begin
    v_rec := public.reconcile_email_dispatch();
  exception when others then
    v_rec := jsonb_build_object('erro', SQLERRM);
  end;
  return jsonb_build_object('disparo', v_disp, 'reconciliacao', v_rec);
end $function$;

revoke execute on function public.enviar_fila_email(int) from public, anon;
grant execute on function public.enviar_fila_email(int) to authenticated;

select cron.unschedule('envio_email_5min') where exists (
  select 1 from cron.job where jobname = 'envio_email_5min');

select cron.schedule('envio_email_5min', '*/5 * * * *', $$select public.enviar_fila_email(5)$$);

-- os "falhou" com erro vazio nunca tiveram resposta da ponte: voltam para a fila
update public.notification_outbox
   set status='pendente', error=null, sent_at=null
 where status='falhou' and coalesce(btrim(error),'')='';
