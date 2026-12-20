-- Snapshot das funções de cancelamento antes da sincronização, 20/12/2026.
-- Executar apenas em eventual reversão autorizada.
CREATE OR REPLACE FUNCTION public.cancelamentos_painel()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_res jsonb;
  v_agora timestamptz := now();
  -- uma vez por consulta, não uma vez por linha
  v_limite72 timestamptz := public.business_deadline(now() - interval '7 days', 72);
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select jsonb_build_object(
    'aguardando_cancelamento', count(*) filter (where status = 'em_cancelamento'),
    'aguardando_prazo_vencido', count(*) filter (
      where status = 'em_cancelamento'
        and cancellation_sent_at is not null
        and v_agora - cancellation_sent_at
            > (v_limite72 - (now() - interval '7 days'))),
    'aguardando_no_prazo', count(*) filter (
      where status = 'em_cancelamento'
        and (cancellation_sent_at is null
             or v_agora - cancellation_sent_at
                <= (v_limite72 - (now() - interval '7 days')))),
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

CREATE OR REPLACE FUNCTION public.conference_check(p_chip uuid, p_revision integer, p_result text, p_activation date DEFAULT NULL::date, p_notes text DEFAULT NULL::text, p_confirm boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.chips; b jsonb; n jsonb; deadline timestamptz; cal int; action text; actor text;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';END IF;
 SELECT revision INTO cal FROM public.holiday_calendar WHERE id=1 FOR SHARE;
 SELECT * INTO r FROM public.chips WHERE id=p_chip FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Chip nao encontrado' USING ERRCODE='P0002';END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Chip ja conferido ou alterado. Atualize.' USING ERRCODE='40001';END IF;
 IF r.status<>'em_cancelamento' OR r.cancellation_sent_at IS NULL OR p_result IS NULL OR p_result NOT IN('cancelado','nao_cancelado','reativar') OR NOT coalesce(p_confirm,false) OR length(p_notes)>2000 THEN RAISE EXCEPTION 'Confirme resultado valido para chip em cancelamento.' USING ERRCODE='22023';END IF;
 deadline:=public.business_deadline(r.cancellation_sent_at,72);b:=to_jsonb(r);action:=CASE p_result WHEN 'cancelado' THEN 'chip_cancelado' WHEN 'reativar' THEN 'chip_conferencia_reativado' ELSE 'chip_nao_cancelado' END;
 PERFORM set_config('app.chip_action',action,true);
 UPDATE public.chips SET status=CASE p_result WHEN 'cancelado' THEN 'cancelado'::public.chip_status WHEN 'reativar' THEN 'ativo'::public.chip_status ELSE status END,activation_date=CASE WHEN p_result='reativar' THEN p_activation ELSE activation_date END,cancellation_effective_at=CASE WHEN p_result='cancelado' THEN now() ELSE cancellation_effective_at END WHERE id=p_chip RETURNING to_jsonb(chips.*) INTO n;
 SELECT full_name||' (@'||username||')' INTO actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.conference_history(chip_id,chip_revision,result,previous_status,new_status,actor_id,actor_name,notes,deadline,calendar_revision,before_data,after_data) VALUES(p_chip,p_revision,p_result,r.status,(n->>'status')::public.chip_status,auth.uid(),actor,nullif(btrim(p_notes),''),deadline,cal,b,n);
 UPDATE public.cancellation_attempts
    SET result = CASE WHEN p_result='cancelado' THEN 'cancelado' ELSE 'nao_cancelado' END,
        resolved_at = now(),
        resolved_by = auth.uid()
  WHERE chip_id = p_chip AND result = 'pendente';

 -- a linha foi conferida: o aviso dela não volta mais para o sino
 DELETE FROM public.alert_acks WHERE alert_key = 'conferencia:' || p_chip::text;
END $function$;


CREATE OR REPLACE FUNCTION public.dashboard_geral()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- era aqui que estourava: uma chamada por linha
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

CREATE OR REPLACE FUNCTION public.linhas_em_cancelamento(p_limite integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      'dias_esperando', greatest(0, extract(day from v_agora - x.cancellation_sent_at)::int),
      'revision', x.revision,
      'purchase_date', x.purchase_date,
      'activation_date', x.activation_date,
      'activation_deadline', x.activation_deadline,
      'status', x.status,
      'alert_key', 'conferencia:' || x.id::text
    ) order by x.cancellation_sent_at, x.iccid), '[]'::jsonb)
  into v_res
  from (
    select c.id, c.iccid, c.msisdn, c.cancellation_sent_at, c.revision,
           c.purchase_date, c.activation_date, c.activation_deadline, c.status,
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

CREATE OR REPLACE FUNCTION public.pedido_linhas(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    ) order by c.cancellation_sent_at, c.iccid)
  , '[]'::jsonb) into v_res
  from public.chips c
  where c.cancellation_batch_id = p_batch;

  return v_res;
end $function$;
