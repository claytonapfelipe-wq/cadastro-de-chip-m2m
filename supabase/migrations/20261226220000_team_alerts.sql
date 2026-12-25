-- Central da equipe. Não apaga tarefas antigas nem altera o calendário.
create function public.team_task_visible(t public.daily_tasks) returns boolean
language sql stable set search_path='' as $$
 select not t.personal and (t.status <> 'pendente' or t.kind <> 'conferir_cancelamento' or t.chip_id is null or exists(
  select 1 from public.chips c where c.id=t.chip_id and c.status='em_cancelamento'
  and c.cancellation_sent_at is not null and public.business_deadline(c.cancellation_sent_at,72)<=now()))
$$;
revoke all on function public.team_task_visible(public.daily_tasks) from public,anon,authenticated;

create table public.team_hourly_clock(
 singleton boolean primary key default true check(singleton),
 next_at timestamptz not null
);
alter table public.team_hourly_clock enable row level security;
revoke all on public.team_hourly_clock from public,anon,authenticated;
insert into public.team_hourly_clock(next_at) values (now()+interval '1 hour');

create function public.team_hourly_due() returns boolean language sql stable set search_path='' as $$
 select case when exists(select from public.team_hourly_clock where next_at<=now()) then
 exists(select from public.daily_tasks t where t.status='pendente' and public.team_task_visible(t)
 and t.due_date<=(now() at time zone 'America/Sao_Paulo')::date)
 and exists(select from public.push_devices d where d.active and public.is_active_user(d.user_id))
 else false end
$$;
revoke all on function public.team_hourly_due() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.alerts_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_all jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  with candidatos as (
    -- estoque: um alerta por fornecedor x operadora
    select p.alert_key, 'estoque'::text as kind,
      case when p.situacao='zerado' then 'critico' else 'atencao' end as severity,
      case when p.situacao='zerado'
           then 'Estoque ZERADO: ' || p.carrier_name || ' — ' || p.supplier_name
           else 'Estoque baixo: ' || p.carrier_name || ' — ' || p.supplier_name end as title,
      p.estoque as stock, p.minimo as min_stock,
      case when p.situacao='zerado'
           then 'Nenhuma linha disponível. '
           else format('Restam %s de %s linhas. ', p.estoque, p.minimo) end
        || format('Comprar %s. Contato: %s.',
                  greatest(p.minimo*2 - p.estoque, p.falta, 0),
                  coalesce(p.contact_name,'sem contato cadastrado')) as detail,
      '/estoque'::text as href, null::timestamptz as ref_at,
      jsonb_build_object('stock',p.estoque,'min',p.minimo) as signature,
      jsonb_build_object('supplier_id',p.supplier_id,'supplier_name',p.supplier_name,
                         'carrier_id',p.carrier_id,'carrier_name',p.carrier_name,
                         'falta',p.falta,
                         'sugestao',greatest(p.minimo*2 - p.estoque, p.falta, 0),
                         'contato',p.contact_name,'telefone',p.phone,'email',p.email) as ctx
      from public.stock_pairs_state() p
     where p.alerta_ligado and not p.nao_pedir and p.minimo > 0
       and p.estoque <= p.minimo
       and not p.pedido_pendente

    union all

    -- conferência do cancelamento: o próprio sino confirma ou reenvia
    select 'conferencia:' || c.id::text, 'conferencia',
      case when public.business_deadline(c.cancellation_sent_at,72) < now() then 'critico' else 'atencao' end,
      case when public.business_deadline(c.cancellation_sent_at,72) < now()
        then 'Conferência atrasada: ' else 'Conferência a vencer: ' end || coalesce(c.msisdn,c.iccid),
      null::int, null::int,
      'Operadora ' || ca.name || ' · prazo de 72 horas úteis para confirmar o cancelamento.',
      '/conferencias', public.business_deadline(c.cancellation_sent_at,72),
      jsonb_build_object('deadline', public.business_deadline(c.cancellation_sent_at,72)),
      jsonb_build_object(
        'chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name,
        'revision', c.revision,
        'can_resend', exists (
          select 1 from public.cancellation_attempts a
           where a.chip_id = c.id and a.result = 'pendente' and a.deadline <= now()
        ),
        'attempts', (select count(*) from public.cancellation_attempts a where a.chip_id = c.id)
      )
    from public.chips c join public.carriers ca on ca.id=c.carrier_id
    where c.status='em_cancelamento' and c.cancellation_sent_at is not null
      and public.business_deadline(c.cancellation_sent_at,72)<=now()

    union all

    select 'ativacao:' || c.id::text, 'ativacao', 'atencao',
      'Ativação vencida: ' || coalesce(c.msisdn,c.iccid), null::int, null::int,
      'Prazo de ativação era ' || to_char(coalesce(c.activation_deadline_override,c.activation_deadline),'DD/MM/YYYY') || '.',
      '/chips', (coalesce(c.activation_deadline_override,c.activation_deadline))::timestamptz,
      jsonb_build_object('deadline', coalesce(c.activation_deadline_override,c.activation_deadline)),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'revision',c.revision)
    from public.chips c
    where c.status='aguardando_ativacao'
      and coalesce(c.activation_deadline_override,c.activation_deadline) < current_date

    union all

    select 'reativacao:' || c.id::text, 'reativacao', 'atencao',
      'Reativação solicitada: ' || coalesce(c.msisdn,c.iccid), null::int, null::int,
      'Aguardando resposta da operadora ' || ca.name || '.',
      '/chips', c.reactivation_requested_at,
      jsonb_build_object('since', c.reactivation_requested_at),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name,'revision',c.revision)
    from public.chips c join public.carriers ca on ca.id=c.carrier_id
    where c.status='reativacao_solicitada'
  ),
  avaliado as (
    select c.*, a.acknowledged_at,
      (select p.full_name from public.profiles p where p.id=a.acknowledged_by) as acknowledged_by_name,
      (a.alert_key is not null and (
         (c.kind='estoque' and
           (a.signature->>'min')::int = c.min_stock
           and c.stock >= (a.signature->>'stock')::int)
         or (c.kind not in ('estoque','conferencia') and a.signature = c.signature))) as acknowledged
    from candidatos c left join public.alert_acks a on a.alert_key=c.alert_key
  ),
  ativos as (select * from avaliado where not coalesce(acknowledged,false))
  select jsonb_build_object(
    'alerts', coalesce((select jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,
        'acknowledged',coalesce(acknowledged,false),'acknowledged_at',acknowledged_at,
        'acknowledged_by_name',acknowledged_by_name,'context',ctx)
      order by case severity when 'critico' then 0 else 1 end, ref_at nulls last, title) from ativos),'[]'::jsonb),
    'acknowledged', coalesce((select jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,'acknowledged',true,
        'acknowledged_at',acknowledged_at,'acknowledged_by_name',acknowledged_by_name,
        'context',ctx) order by acknowledged_at desc)
      from avaliado where coalesce(acknowledged,false)),'[]'::jsonb),
    'counts', jsonb_build_object(
      'total',(select count(*) from ativos),
      'critico',(select count(*) from ativos where severity='critico'),
      'estoque',(select count(*) from ativos where kind='estoque'),
      'conferencia',(select count(*) from ativos where kind='conferencia'),
      'ativacao',(select count(*) from ativos where kind='ativacao'),
      'reativacao',(select count(*) from ativos where kind='reativacao'))
  ) into v_all;
  return v_all;
end $function$
;

CREATE OR REPLACE FUNCTION public.my_tasks(p_filter jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid   uuid := auth.uid();
  v_show  text := coalesce(p_filter->>'situacao','abertas');
  v_rows  jsonb;
  v_counts jsonb;
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  select coalesce(jsonb_agg(x order by x.due_date, x.created_at), '[]'::jsonb) into v_rows
  from (
    select t.id, t.title, t.detail, t.kind::text, t.status::text,
           t.due_date, t.chip_id, t.done_note, t.created_at,
           t.assigned_to,
           coalesce(pa.full_name, pa.username) as assigned_name,
           t.claimed_by,
           coalesce(pc.full_name, pc.username) as claimed_name,
           t.done_by,
           coalesce(pd.full_name, pd.username) as done_by_name,
           t.done_at,
           (t.claimed_by = v_uid) as claimed_by_me,
           -- de onde a tarefa veio: 'sistema:*' = pendência do próprio sistema
           t.source_key,
           t.personal,
           c.iccid, c.msisdn,
           ca.name as carrier_name
    from public.daily_tasks t
    left join public.profiles pa on pa.id = t.assigned_to
    left join public.profiles pc on pc.id = t.claimed_by
    left join public.profiles pd on pd.id = t.done_by
    left join public.chips c on c.id = t.chip_id
    left join public.carriers ca on ca.id = c.carrier_id
    where public.team_task_visible(t) AND case v_show
            when 'abertas'    then t.status = 'pendente'
            when 'concluidas' then t.status = 'concluida'
            when 'minhas'     then t.claimed_by = v_uid and t.status = 'pendente'
            when 'sistema'    then t.status = 'pendente' and t.source_key like 'sistema:%'
            else true
          end
  ) x;

  select jsonb_build_object(
    'pendentes', count(*) filter (where t.status='pendente'),
    'atrasadas', count(*) filter (where t.status='pendente' and t.due_date < current_date),
    'hoje',      count(*) filter (where t.status='pendente' and t.due_date = current_date),
    'comigo',    count(*) filter (where t.status='pendente' and t.claimed_by = v_uid),
    'sem_dono',  count(*) filter (where t.status='pendente' and t.claimed_by is null),
    'do_sistema', count(*) filter (where t.status='pendente' and t.source_key like 'sistema:%'),
    'concluidas_hoje', count(*) filter (where t.status='concluida'
                          and t.done_at >= current_date)
  ) into v_counts
  from public.daily_tasks t WHERE public.team_task_visible(t);

  return jsonb_build_object(
    'rows', v_rows, 'counts', v_counts,
    'is_admin', public.is_active_admin(v_uid));
end $function$
;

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
  ) into v_tarefas from public.daily_tasks t where public.team_task_visible(t);

  select jsonb_build_object(
    'pedidos_abertos', count(*) filter (where status='em_cancelamento'),
    'processos', count(*) filter (where status='em_cancelamento' and cancellation_sent_at is not null),
    -- era aqui que estourava: uma chamada por linha
    'atrasados', count(*) filter (where status='em_cancelamento'
                    and cancellation_sent_at is not null
                    and public.business_deadline(cancellation_sent_at,72) < v_agora),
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
end $function$
;

CREATE OR REPLACE FUNCTION public.alertar_tarefas_pendentes(p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := coalesce(p_actor, auth.uid());
  v_cfg jsonb; v_n int; v_atrasadas int; v_linhas text; v_texto text;
  v_total int := 0; v_r record; v_envio jsonb;
  v_exp text; v_assinatura text;
begin
  v_exp := public.jornada_hoje()->>'expediente';
  if v_exp <> 'atendendo' then
    return jsonb_build_object('enviadas',0,'motivo','fora do horário de trabalho ('||coalesce(v_exp,'?')||')');
  end if;

  select value into v_cfg from public.app_settings where key='notificacoes';
  if v_cfg is null or v_cfg->>'email_ativo' is distinct from 'true' then
    return jsonb_build_object('enviadas',0,'motivo','envio por e-mail desligado');
  end if;

  select count(*), count(*) filter (where due_date < current_date)
    into v_n, v_atrasadas
    from public.daily_tasks t where status='pendente' and public.team_task_visible(t);

  if v_n = 0 then
    return jsonb_build_object('enviadas',0,'motivo','nenhuma tarefa em aberto');
  end if;

  select coalesce(string_agg('• ' || title ||
           case when due_date < current_date then ' (atrasada)' else '' end,
           chr(10) order by due_date, title), '')
    into v_linhas
    from public.daily_tasks t where status='pendente' and public.team_task_visible(t);

  v_texto := 'Atenção, equipe:' || chr(10) || chr(10) ||
    case when v_n = 1 then 'Há 1 tarefa em aberto.'
         else 'Há ' || v_n || ' tarefas em aberto.' end ||
    case when v_atrasadas > 0 then ' Sendo ' || v_atrasadas || ' atrasada(s).' else '' end ||
    chr(10) || chr(10) || v_linhas || chr(10) || chr(10) ||
    'Abra Tarefas do dia no sistema, assuma a sua e registre a conclusão.' ||
    chr(10) || chr(10) || 'CarBlock Rastreadores';

  -- uma vez por dia, e só se a lista mudou desde o último envio
  v_assinatura := md5(v_texto);
  if exists (
    select 1 from public.notification_outbox o
     where o.data->>'tipo' = 'tarefas_pendentes'
       and o.data->>'assinatura' = v_assinatura
       and o.created_at::date = current_date
  ) then
    return jsonb_build_object('enviadas',0,'motivo','mesma lista já avisada hoje','pendentes',v_n);
  end if;

  for v_r in select * from public.notification_recipients('email') loop
    insert into public.notification_outbox (channel, user_id, title, body, data)
    values ('email', v_r.user_id,
            'Tarefas em aberto: ' || v_n || ' — CarBlock', v_texto,
            jsonb_build_object('tipo','tarefas_pendentes','pendentes',v_n,'assinatura',v_assinatura));
    v_total := v_total + 1;
  end loop;

  v_envio := public.dispatch_email_queue(5);
  return jsonb_build_object('enviadas', v_total, 'pendentes', v_n,
                            'atrasadas', v_atrasadas, 'disparo', v_envio);
end $function$
;

CREATE OR REPLACE FUNCTION public.resend_cancellation(p_chip uuid, p_revision integer, p_notes text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    r public.chips;
    cal integer;
    next_number integer;
    open_attempt public.cancellation_attempts;
BEGIN
    IF NOT public.is_active_user(auth.uid()) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF length(coalesce(p_notes, '')) > 2000 THEN
        RAISE EXCEPTION 'Observacao longa demais.' USING ERRCODE = '22023';
    END IF;

    SELECT revision INTO cal FROM public.holiday_calendar WHERE id = 1 FOR SHARE;

    SELECT * INTO r FROM public.chips WHERE id = p_chip FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Chip nao encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF r.revision IS DISTINCT FROM p_revision THEN
        RAISE EXCEPTION 'Chip alterado por outro usuario. Atualize.' USING ERRCODE = '40001';
    END IF;

    IF r.status <> 'em_cancelamento' THEN
        RAISE EXCEPTION 'So se reenvia chip que esta em cancelamento.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO open_attempt
      FROM public.cancellation_attempts a
     WHERE a.chip_id = p_chip AND a.result = 'pendente'
     ORDER BY a.attempt_number DESC LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nao ha tentativa pendente para reenviar.' USING ERRCODE = '22023';
    END IF;

    IF public.business_deadline(r.cancellation_sent_at,72) > now() THEN
        RAISE EXCEPTION 'Ainda dentro das 72 horas uteis: o prazo vence em %.',
            to_char(open_attempt.deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.cancellation_attempts
       SET result = 'nao_cancelado',
           resolved_at = now(),
           resolved_by = auth.uid(),
           notes = coalesce(nullif(btrim(p_notes), ''), 'Reenviado: a operadora nao havia cancelado.')
     WHERE id = open_attempt.id;

    SELECT coalesce(max(attempt_number), 0) + 1 INTO next_number
      FROM public.cancellation_attempts WHERE chip_id = p_chip;

    INSERT INTO public.cancellation_attempts
        (chip_id, attempt_number, sent_at, deadline, calendar_revision, created_by, notes)
    VALUES (p_chip, next_number, now(), public.business_deadline(now(), 72), cal, auth.uid(),
            nullif(btrim(p_notes), ''));

    PERFORM set_config('app.chip_action', 'chip_cancelamento_enviado', true);
    UPDATE public.chips SET cancellation_sent_at = now() WHERE id = p_chip;

    -- Preserva a identidade da tarefa e retira a cobrança da fila até o próximo prazo.
    UPDATE public.daily_tasks set due_date=(public.business_deadline(now(),72) at time zone 'America/Sao_Paulo')::date,
      claimed_by=null,claimed_at=null
    where not personal and chip_id=p_chip and kind='conferir_cancelamento' and status='pendente';
    UPDATE public.team_reminder_settings s set next_at=public.business_deadline(now(),72)
    from public.daily_tasks t where s.task_id=t.id and t.chip_id=p_chip and t.kind='conferir_cancelamento' and not t.personal;
    DELETE FROM public.alert_acks WHERE alert_key='conferencia:'||p_chip::text;
    RETURN next_number;
END $function$
;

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
 IF p_result='nao_cancelado' THEN
   PERFORM public.resend_cancellation(p_chip,p_revision,p_notes);
   SELECT to_jsonb(c) INTO n FROM public.chips c WHERE c.id=p_chip;
 ELSE
 PERFORM set_config('app.chip_action',action,true);
 UPDATE public.chips SET status=CASE p_result WHEN 'cancelado' THEN 'cancelado'::public.chip_status WHEN 'reativar' THEN 'ativo'::public.chip_status ELSE status END,activation_date=CASE WHEN p_result='reativar' THEN p_activation ELSE activation_date END,cancellation_effective_at=CASE WHEN p_result='cancelado' THEN now() ELSE cancellation_effective_at END WHERE id=p_chip RETURNING to_jsonb(chips.*) INTO n;
 END IF;
 SELECT full_name||' (@'||username||')' INTO actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.conference_history(chip_id,chip_revision,result,previous_status,new_status,actor_id,actor_name,notes,deadline,calendar_revision,before_data,after_data) VALUES(p_chip,p_revision,p_result,r.status,(n->>'status')::public.chip_status,auth.uid(),actor,nullif(btrim(p_notes),''),deadline,cal,b,n);
 UPDATE public.cancellation_attempts
    SET result = CASE WHEN p_result='cancelado' THEN 'cancelado' ELSE 'nao_cancelado' END,
        resolved_at = now(),
        resolved_by = auth.uid()
  WHERE chip_id = p_chip AND result = 'pendente' AND p_result <> 'nao_cancelado';

 IF p_result<>'nao_cancelado' THEN
   UPDATE public.daily_tasks SET status='concluida',done_at=now(),done_by=auth.uid(),
     done_note=coalesce(nullif(btrim(p_notes),''),case when p_result='cancelado' then 'Linha cancelada' else 'Linha reativada' end)
   WHERE chip_id=p_chip and kind='conferir_cancelamento' and not personal and status='pendente';
 END IF;
 -- a linha foi conferida: o aviso dela não volta mais para o sino
 DELETE FROM public.alert_acks WHERE alert_key = 'conferencia:' || p_chip::text;
END $function$
;

CREATE OR REPLACE FUNCTION public.complete_task_with_result(p_task uuid, p_result text, p_activation date DEFAULT NULL::date, p_note text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t public.daily_tasks; r record; v_uid uuid := auth.uid();
  v_action text; v_acao text;
begin
  IF p_actor IS NOT NULL AND p_actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'O operador informado não corresponde à sessão.' USING ERRCODE='42501';
  END IF;
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.' using errcode='42501';
  end if;
  if p_result not in ('cancelado','nao_cancelado','reativado') then
    raise exception 'Resultado inválido.' using errcode='22023';
  end if;

  select * into t from public.daily_tasks where id = p_task for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode='P0002'; end if;
  IF NOT (public.is_active_admin(v_uid) OR
    (NOT t.personal AND (t.claimed_by=v_uid OR
      (t.claimed_by IS NULL AND (t.assigned_to IS NULL OR t.assigned_to=v_uid))))
    OR (t.personal AND t.created_by=v_uid)) THEN
    RAISE EXCEPTION 'Esta tarefa não pertence a você.' USING ERRCODE='42501';
  END IF;
  IF t.personal AND t.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Lembrete particular de outro colaborador.' USING ERRCODE='42501';
  END IF;
  if t.status = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode='22023'; end if;

  if t.chip_id is null then
    perform public.set_task_status(p_task,'concluida',p_note,v_uid);
    return jsonb_build_object('ok',true,'acao',null);
  end if;

  select id, revision, status, cancellation_effective_at, reactivation_requested_at
    into r from public.chips where id = t.chip_id for update;

  if t.kind='conferir_cancelamento' and not public.team_task_visible(t) then
    raise exception 'Conferência já resolvida ou reagendada. Atualize a lista.';
  end if;
  if r.status = 'em_cancelamento' then
    -- o caminho oficial da conferência: grava histórico e resolve a tentativa
    if p_result = 'reativado' then
      raise exception 'O chip está em cancelamento; use "não cancelou" ou confirme o cancelamento.' using errcode='22023';
    end if;
    perform public.conference_check(t.chip_id, r.revision,
      case when p_result='cancelado' then 'cancelado' else 'nao_cancelado' end,
      null, p_note, true);
    v_acao := case when p_result='cancelado' then 'chip_cancelado' else 'chip_nao_cancelado' end;
    if t.kind='conferir_cancelamento' then
      return jsonb_build_object('ok',true,'acao',v_acao);
    end if;

  elsif r.status = 'reativacao_solicitada' and p_result = 'reativado' then
    if p_activation is null then
      raise exception 'Informe a data em que a linha voltou a funcionar.' using errcode='22023';
    end if;
    perform public.chip_action(t.chip_id, r.revision, 'chip_reativado', p_activation);
    v_acao := 'chip_reativado';

  elsif p_result = 'cancelado' and r.status <> 'cancelado' then
    perform public.chip_action(t.chip_id, r.revision, 'chip_cancelado', null);
    v_acao := 'chip_cancelado';

  elsif p_result = 'reativado' then
    perform public.chip_action(t.chip_id, r.revision, 'chip_reativado', coalesce(p_activation, current_date));
    v_acao := 'chip_reativado';

  else
    -- nada a mudar no chip: só registra a conferência no histórico dele
    insert into public.conference_history
      (chip_id, chip_revision, result, previous_status, new_status, actor_id, actor_name,
       notes, deadline, calendar_revision, before_data, after_data)
    select t.chip_id, r.revision, p_result, r.status, r.status, v_uid,
           coalesce(p.full_name,'') || ' (@' || p.username || ')',
           nullif(btrim(coalesce(p_note,'')),''), null,
           (select revision from public.holiday_calendar where id=1),
           to_jsonb(r), to_jsonb(r)
    from public.profiles p where p.id = v_uid;
    v_acao := null;
  end if;

  perform public.set_task_status(p_task,'concluida',p_note,v_uid);

  return jsonb_build_object('ok',true,'acao',v_acao);
end $function$
;

CREATE OR REPLACE FUNCTION public.claim_reminder_push()
 RETURNS TABLE(device_token text, destination text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with eligible as (
  select p.owner_id,p.enabled_at from public.reminder_preferences p
  where p.push_enabled and public.is_active_user(p.owner_id)
  and exists(select 1 from public.push_devices d where d.active and d.user_id=p.owner_id)
 ), agenda as (
 select n.id,n.target_user from public.admin_notices n join eligible e on e.owner_id=n.target_user
 join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
 where n.private_notice and n.href='/agenda' and n.created_by=n.target_user and r.read_at is null
 and n.created_at>=greatest(now()-interval '5 minutes',e.enabled_at)
 and n.cancela_em>now() and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)
 order by n.created_at limit 60
 ), claimed as (
 insert into public.reminder_push_claims select id from agenda on conflict do nothing returning notice_id
 ), team as (
 update public.team_reminder_settings s set next_at=now()+make_interval(mins=>s.minutes)
 from public.daily_tasks t,eligible e where t.id=s.task_id and e.owner_id=s.owner_id
 and t.claimed_by=s.owner_id and public.team_task_visible(t) and t.status='pendente'
 and s.minutes>0 and s.next_at<=now()
 returning s.owner_id
 ), hourly as (
 update public.team_hourly_clock set next_at=now()+interval '1 hour'
 where next_at<=now() and public.team_hourly_due() returning singleton
 ), recipients as (
 select p.id as uid,'/tarefas' as path from public.profiles p cross join hourly where public.is_active_user(p.id)
 union
 select target_user as uid,'/agenda' as path from agenda join claimed on notice_id=id
 union select owner_id,'/tarefas' from team
 )
 select distinct d.token::text,r.path from recipients r join public.push_devices d on d.user_id=r.uid where d.active
$function$
;

CREATE OR REPLACE FUNCTION public.queue_reminder_push()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ticket uuid; v_request bigint;
begin
  delete from public.reminder_ticks where issued_at<now()-interval '1 day';
  if not public.team_hourly_due() and not exists (
    select from public.reminder_preferences p
    where p.push_enabled and public.is_active_user(p.owner_id)
      and exists(select from public.push_devices d where d.active and d.user_id=p.owner_id)
      and (exists(select from public.team_reminder_settings s
                  join public.daily_tasks t on t.id=s.task_id and t.claimed_by=s.owner_id
                  where s.owner_id=p.owner_id and s.minutes>0 and s.next_at<=now() and t.status='pendente' and public.team_task_visible(t))
        or exists(select from public.admin_notices n
          join public.admin_notice_reads r on r.notice_id=n.id and r.user_id=n.target_user
          where n.target_user=p.owner_id and n.private_notice and n.href='/agenda'
            and n.created_by=n.target_user and r.read_at is null and n.cancela_em>now()
            and n.created_at>=greatest(now()-interval '5 minutes',p.enabled_at)
            and not exists(select from public.reminder_push_claims c where c.notice_id=n.id)))
  ) then return; end if;
  insert into public.reminder_ticks default values returning ticket into v_ticket;
  select net.http_post(
    url:='https://zebkdaihkkcjikndaduo.supabase.co/functions/v1/reminder-push',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('ticket',v_ticket),timeout_milliseconds:=45000
  ) into v_request;
  update public.reminder_ticks set request_id=v_request where ticket=v_ticket;
end $function$
;
