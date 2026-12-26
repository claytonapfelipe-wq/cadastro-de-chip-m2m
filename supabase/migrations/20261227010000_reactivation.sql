-- Reativação tem calendário próprio. Não altera o prazo do cancelamento.
create function public.reactivation_deadline(p_start timestamptz)
returns timestamptz language plpgsql stable strict set search_path='' as $$
declare
  local_start timestamp := p_start at time zone 'America/Sao_Paulo';
  d date := local_start::date;
  inicio timestamp;
  fim timestamp;
  saldo interval := interval '72 hours';
begin
  for i in 1..366 loop
    if extract(isodow from d) <= 5 and not exists (
      select from public.effective_holidays(extract(year from d)::int) h where h.day=d and h.active
    ) then
      inicio := greatest(local_start,d+time '08:00');
      fim := d+time '18:00';
      if inicio < fim then
        if fim-inicio >= saldo then return (inicio+saldo) at time zone 'America/Sao_Paulo'; end if;
        saldo := saldo-(fim-inicio);
      end if;
    end if;
    d := d+1;
  end loop;
  raise exception 'Verifique o calendário de feriados.';
end $$;
revoke all on function public.reactivation_deadline(timestamptz) from public,anon,authenticated;

create table public.reactivation_tracking(
  id uuid primary key default gen_random_uuid(),
  chip_id uuid not null references public.chips(id),
  requested_at timestamptz not null,
  last_reminded date,
  confirmed_at timestamptz,
  informed_at timestamptz,
  informed_by uuid references public.profiles(id),
  client_id uuid,
  reseller_id uuid,
  unique(chip_id,requested_at)
);
alter table public.reactivation_tracking enable row level security;
revoke all on public.reactivation_tracking from public,anon,authenticated;
insert into public.reactivation_tracking(chip_id,requested_at)
 select id,reactivation_requested_at from public.chips where status='reativacao_solicitada' and reactivation_requested_at is not null;

create function public.reactivation_due() returns boolean language sql stable set search_path='' as $$
 select (now() at time zone 'America/Sao_Paulo')::time >= time '09:00'
 and exists(select from public.reactivation_tracking t join public.chips c on c.id=t.chip_id
   where c.status='reativacao_solicitada' and c.reactivation_requested_at=t.requested_at
     and t.last_reminded is distinct from (now() at time zone 'America/Sao_Paulo')::date)
 and exists(select from public.push_devices d where d.active and public.is_active_user(d.user_id))
$$;
revoke all on function public.reactivation_due() from public,anon,authenticated;

create function public.reactivation_preview() returns timestamptz
language sql stable security definer set search_path='' as $$
 select case when public.is_active_user(auth.uid()) then public.reactivation_deadline(now()) end
$$;
revoke all on function public.reactivation_preview() from public,anon;
grant execute on function public.reactivation_preview() to authenticated;
;
CREATE OR REPLACE FUNCTION public.chip_action(p_id uuid, p_revision integer, p_action text, p_activation_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u uuid:=auth.uid(); r public.chips;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF p_action IN ('chip_cancelado','chip_nao_cancelado') THEN PERFORM public.conference_check(p_id,p_revision,CASE WHEN p_action='chip_cancelado' THEN 'cancelado' ELSE 'nao_cancelado' END,NULL,NULL,true);RETURN p_id;END IF; SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('chip_ativado','chip_cancelamento_enviado','chip_cancelado','chip_nao_cancelado','chip_reativacao_solicitada','chip_reativado','chip_inativado') THEN RAISE EXCEPTION 'Ação inválida.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_cancelamento_enviado' THEN
   RAISE EXCEPTION 'Use a aba Cancelamentos: informe motivo obrigatório e desvincule antes do envio.' USING ERRCODE='22023';
 END IF;
 IF p_action='chip_ativado' AND r.status='inativo' AND r.cancellation_effective_at IS NOT NULL THEN
    RAISE EXCEPTION 'Linha já cancelada pela operadora: solicite reativação em vez de ativar.' USING ERRCODE='22023';
  END IF;
  IF p_action='chip_inativado' AND r.status IN ('em_cancelamento','reativacao_solicitada') THEN
    RAISE EXCEPTION 'Conclua o pedido de cancelamento ou reativação antes de inativar.' USING ERRCODE='22023';
  END IF;
  IF p_action='chip_reativado' AND p_activation_date < (r.cancellation_effective_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A reativação não pode ser anterior ao cancelamento efetivado.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_reativado' AND (r.status<>'reativacao_solicitada' OR p_activation_date IS NULL OR p_activation_date < (r.reactivation_requested_at AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'Confirme a reativação após o pedido.' USING ERRCODE='22023'; END IF; PERFORM set_config('app.chip_action',p_action,true);
 UPDATE public.chips SET
 status=CASE p_action WHEN 'chip_inativado' THEN 'inativo'::public.chip_status WHEN 'chip_ativado' THEN 'ativo'::public.chip_status WHEN 'chip_reativacao_solicitada' THEN 'reativacao_solicitada'::public.chip_status WHEN 'chip_reativado' THEN 'ativo'::public.chip_status WHEN 'chip_cancelamento_enviado' THEN 'em_cancelamento'::public.chip_status WHEN 'chip_cancelado' THEN 'cancelado'::public.chip_status ELSE status END,
 reactivation_requested_at=CASE WHEN p_action='chip_reativacao_solicitada' THEN now() ELSE reactivation_requested_at END, reactivation_date=CASE WHEN p_action='chip_reativado' THEN p_activation_date WHEN p_action='chip_reativacao_solicitada' THEN NULL ELSE reactivation_date END, activation_date=CASE WHEN p_action IN ('chip_ativado','chip_reativado') THEN p_activation_date ELSE activation_date END,
 cancellation_sent_at=CASE WHEN p_action='chip_cancelamento_enviado' THEN now() ELSE cancellation_sent_at END,
 cancellation_effective_at=CASE WHEN p_action='chip_cancelado' THEN now() WHEN p_action='chip_cancelamento_enviado' THEN NULL ELSE cancellation_effective_at END
 WHERE id=p_id;
 IF p_action='chip_reativacao_solicitada' THEN
   INSERT INTO public.reactivation_tracking(chip_id,requested_at,last_reminded) values(p_id,now(),
     case when (now() at time zone 'America/Sao_Paulo')::time >= time '09:00' then (now() at time zone 'America/Sao_Paulo')::date end);
   INSERT INTO public.daily_tasks(title,detail,kind,due_date,chip_id,source_key,created_by)
   VALUES ('Conferir reativação: '||coalesce(r.msisdn,r.iccid),
     'Confira com a operadora se a linha já voltou a funcionar. Após a confirmação, confira o vínculo e avise o solicitante pelo sino.',
     'conferir_reativacao',(public.reactivation_deadline(now()) at time zone 'America/Sao_Paulo')::date,p_id,
     'reativacao:'||p_id||':'||r.revision,u);
 ELSIF p_action='chip_reativado' THEN
   UPDATE public.reactivation_tracking set confirmed_at=now()
    where chip_id=p_id and requested_at=r.reactivation_requested_at;
   UPDATE public.daily_tasks set status='concluida',done_by=u,done_at=now(),done_note='Reativação confirmada'
    where chip_id=p_id and kind='conferir_reativacao' and not personal and status='pendente';
 END IF;
 -- Notificação exclusiva da equipe: nenhuma mensagem é enviada ao cliente.
 IF p_action IN ('chip_ativado','chip_reativado','chip_reativacao_solicitada','chip_inativado') THEN
  INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
  VALUES ('chip',NULL,'Situação do chip atualizada',
          'ICCID '||r.iccid||' · ação '||p_action,'/chips');
 END IF;
 RETURN p_id;
end $function$
;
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

    select 'reativacao:'||c.id,'reativacao',
      case when prazo.limite<=now() then 'critico' else 'atencao' end,
      'A linha já reativou? '||coalesce(c.msisdn,c.iccid),null::int,null::int,
      ca.name||case when prazo.limite<=now() then ' · Prazo vencido em ' else ' · Prazo até ' end||
      to_char(prazo.limite at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')||' (São Paulo). Confira diariamente.',
      '/reativacao',prazo.limite,jsonb_build_object('since',c.reactivation_requested_at),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'revision',c.revision)
    from public.chips c join public.carriers ca on ca.id=c.carrier_id
    cross join lateral (select public.reactivation_deadline(c.reactivation_requested_at) limite) prazo
    where c.status='reativacao_solicitada'
    union all
    select 'avisar:'||t.id||':'||c.revision,'reativacao','atencao',
      'Linha ativa · '||coalesce(c.msisdn,c.iccid),null::int,null::int,
      case when cu.id is not null then 'Cliente vinculado · '||cu.name
           when re.id is not null then 'Revendedor vinculado · '||re.name
           else 'Sem vínculo ativo. Vincule a linha ao solicitante.' end,
      '/chips',t.confirmed_at,'{}'::jsonb,
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'ativa',true,
        'vinculada',cu.id is not null or re.id is not null)
    from public.reactivation_tracking t join public.chips c on c.id=t.chip_id
    left join public.customers cu on cu.id=c.client_id and cu.active
    left join public.resellers re on re.id=c.reseller_id and re.active
    where c.status='ativo' and c.reactivation_requested_at=t.requested_at
      and t.confirmed_at is not null and t.informed_at is null
  ),
  avaliado as (
    select c.*, a.acknowledged_at,
      (select p.full_name from public.profiles p where p.id=a.acknowledged_by) as acknowledged_by_name,
      (a.alert_key is not null and (
         (c.kind='estoque' and
           (a.signature->>'min')::int = c.min_stock
           and c.stock >= (a.signature->>'stock')::int)
         or (c.kind not in ('estoque','conferencia','reativacao') and a.signature = c.signature))) as acknowledged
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
CREATE OR REPLACE FUNCTION public.ack_alert(p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_feed jsonb;
  v_item jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';
  END IF;
  IF length(coalesce(p_key,'')) < 3 OR length(p_key) > 200 THEN
    RAISE EXCEPTION 'Alerta invalido.' USING ERRCODE='22023';
  END IF;

  v_feed := public.alerts_feed();
  SELECT e INTO v_item FROM jsonb_array_elements(v_feed->'alerts') e WHERE e->>'key' = p_key;
  IF v_item IS NULL THEN
    RAISE EXCEPTION 'Este alerta nao esta mais ativo.' USING ERRCODE='P0002';
  END IF;

  IF v_item->>'kind'='reativacao' THEN
    IF p_key not like 'avisar:%' THEN raise exception 'Confirme a reativação na linha.'; END IF;
    PERFORM 1 FROM public.chips c WHERE c.id=(v_item->'context'->>'chip_id')::uuid FOR UPDATE;
    UPDATE public.reactivation_tracking t SET informed_at=now(),informed_by=v_uid,
      client_id=c.client_id,reseller_id=c.reseller_id
    FROM public.chips c WHERE c.id=t.chip_id and c.status='ativo'
      and c.reactivation_requested_at=t.requested_at and t.confirmed_at is not null and t.informed_at is null
      and p_key='avisar:'||t.id||':'||c.revision
      and (exists(select from public.customers where id=c.client_id and active)
        or exists(select from public.resellers where id=c.reseller_id and active));
    IF NOT FOUND THEN raise exception 'Confira o vínculo ativo e atualize o sino.'; END IF;
  ELSE
  INSERT INTO public.alert_acks (alert_key, acknowledged_by, acknowledged_at, signature)
  VALUES (p_key, v_uid, now(), public.alert_signature(p_key))
  ON CONFLICT (alert_key) DO UPDATE
    SET acknowledged_by=v_uid, acknowledged_at=now(), signature=EXCLUDED.signature;

  END IF;
  INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    VALUES (v_uid,'alerta_resolvido','alerta',NULL,
      jsonb_build_object('key',p_key,'title',v_item->>'title','kind',v_item->>'kind'));
END $function$
;
CREATE OR REPLACE FUNCTION public.linhas_para_reativar(p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
           (select name from public.resellers where id=c.reseller_id) as revendedor,
           case when c.status='reativacao_solicitada' then public.reactivation_deadline(c.reactivation_requested_at) end as prazo_reativacao,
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
end $function$
;
CREATE OR REPLACE FUNCTION public.sync_daily_tasks(p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid; v_n int := 0; v_r record;
  v_agora timestamptz := now();
  v_quando timestamptz;
  v_dia date;
begin
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    -- Execução exclusivamente pela rotina interna pg_cron, fora da API autenticada.
    IF session_user NOT IN ('postgres','supabase_admin') THEN
      RAISE EXCEPTION 'Execução não autorizada.' USING ERRCODE='42501';
    END IF;
    v_uid := p_actor;
  ELSIF p_actor IS NOT NULL AND p_actor IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'O operador informado não corresponde à sessão.' USING ERRCODE='42501';
  END IF;
  if v_uid is null or not public.is_active_admin(v_uid) then
    raise exception 'Apenas administradores geram as tarefas do dia.';
  end if;

  v_quando := public.proximo_horario_tarefa(v_agora);
  v_dia := (v_quando at time zone 'America/Sao_Paulo')::date;

  /* O dono pediu: a aba de tarefas NUNCA pode estar vazia. Além das
     conferências de chip, entram o estoque baixo e a agenda do dia. */

  for v_r in
    select c.id, c.iccid, c.msisdn, ca.name as operadora, 'cancelamento' as tipo,
           'conferir_cancelamento' as kind, 'Conferir cancelamento: ' as titulo
    from public.chips c left join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'em_cancelamento'

    union all
    select c.id, c.iccid, c.msisdn, ca.name, 'ativacao', 'conferir_ativacao',
           'Conferir ativação: '
    from public.chips c left join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'aguardando_ativacao'
      and c.activation_deadline is not null
      and c.activation_deadline::date <= current_date
  loop
    insert into public.daily_tasks
      (title, detail, kind, due_date, chip_id, source_key, created_by)
    values (
      v_r.titulo || coalesce(v_r.msisdn, v_r.iccid),
      case v_r.tipo
        when 'cancelamento' then 'Confirmar com a operadora ' || coalesce(v_r.operadora,'—') || ' se o cancelamento foi concluído.'
        when 'reativacao' then 'Confirmar se a linha voltou ativa na operadora ' || coalesce(v_r.operadora,'—') || '.'
        else 'O prazo de ativação venceu. Confirmar com ' || coalesce(v_r.operadora,'—') || ' se a linha ativou.'
      end,
      v_r.kind::public.task_kind, v_dia, v_r.id,
      v_r.tipo || ':' || v_r.id::text, v_uid)
    on conflict (source_key) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;

  /* ---------------- estoque baixo vira tarefa da equipe ---------------- */
  for v_r in
    select p.supplier_id, p.carrier_id, p.supplier_name, p.carrier_name,
           p.estoque, p.minimo,
           greatest(p.minimo*2 - p.estoque, p.minimo - p.estoque, 1) as sugestao
      from public.stock_pairs_state() p
     where p.precisa_aviso
  loop
    insert into public.daily_tasks
      (title, detail, kind, due_date, source_key, created_by)
    values (
      'Repor estoque: ' || v_r.carrier_name || ' — ' || v_r.supplier_name,
      'Restam ' || v_r.estoque || ' de ' || v_r.minimo ||
        ' linhas. Pedido sugerido: ' || v_r.sugestao || '.',
      'estoque_baixo', v_dia,
      'estoque_baixo:' || v_r.supplier_id::text || ':' || coalesce(v_r.carrier_id::text,'sem'),
      v_uid)
    on conflict (source_key) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;

  /* ---------------- agenda: vencida e de hoje ----------------
     A agenda é privada: a tarefa nasce para o dono dela (created_by) e
     marcada como pessoal, para não se misturar com o quadro da equipe. */
  for v_r in
    select t.id, t.created_by as dono, t.title, t.due_date,
           case when t.due_date < v_dia then 'agenda_vencida' else 'agenda_hoje' end as tipo
      from public.daily_tasks t
     where t.personal
       and t.status <> 'concluida'
       and t.due_date <= v_dia
       and t.routine_key is null
  loop
    insert into public.daily_tasks
      (title, detail, kind, due_date, source_key, created_by, personal)
    values (
      case v_r.tipo when 'agenda_vencida'
           then 'Agenda vencida: ' else 'Agenda de hoje: ' end || v_r.title,
      case v_r.tipo when 'agenda_vencida'
           then 'Era para ' || to_char(v_r.due_date,'DD/MM/YYYY') || ' e ainda não foi concluída.'
           else 'Está marcada para hoje.' end,
      v_r.tipo::public.task_kind, v_dia,
      'agenda:' || v_r.id::text, v_r.dono, true)
    on conflict (source_key) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;

  return jsonb_build_object(
    'criadas', v_n,
    'criando_agora', true,
    'fora_do_expediente', false,
    'proxima_janela', v_quando,
    'dia_das_tarefas', v_dia);
end $function$
;
CREATE OR REPLACE FUNCTION public.team_task_visible(t daily_tasks)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select not t.personal and (t.kind <> 'conferir_reativacao' or t.status <> 'pendente' or exists (
   select from public.chips c where c.id=t.chip_id and c.status='reativacao_solicitada'
    and c.reactivation_requested_at<=t.created_at))
 and (t.status <> 'pendente' or t.kind <> 'conferir_cancelamento' or t.chip_id is null or exists(
  select 1 from public.chips c where c.id=t.chip_id and c.status='em_cancelamento'
  and c.cancellation_sent_at is not null and public.business_deadline(c.cancellation_sent_at,72)<=now()))
$function$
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
  if t.kind='conferir_reativacao' and (not public.team_task_visible(t) or p_result is distinct from 'reativado') then
    raise exception 'Só confirme a reativação quando a linha voltar a funcionar.';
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
    if t.kind='conferir_reativacao' then
      update public.daily_tasks set done_note=coalesce(nullif(btrim(p_note),''),done_note) where id=p_task;
      return jsonb_build_object('ok',true,'acao','chip_reativado');
    end if;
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
CREATE OR REPLACE FUNCTION public.team_hourly_due()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case when exists(select from public.team_hourly_clock where next_at<=now()) then
 exists(select from public.daily_tasks t where t.status='pendente' and t.kind<>'conferir_reativacao' and public.team_task_visible(t)
 and t.due_date<=(now() at time zone 'America/Sao_Paulo')::date)
 and exists(select from public.push_devices d where d.active and public.is_active_user(d.user_id))
 else false end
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
  if not public.reactivation_due() and not public.team_hourly_due() and not exists (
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
 ), daily as (
 update public.reactivation_tracking t set last_reminded=(now() at time zone 'America/Sao_Paulo')::date
 from public.chips c where c.id=t.chip_id and c.status='reativacao_solicitada'
 and c.reactivation_requested_at=t.requested_at and public.reactivation_due()
 and t.last_reminded is distinct from (now() at time zone 'America/Sao_Paulo')::date
 returning t.id
 ), recipients as (
 select p.id as uid,'/reativacao' as path from public.profiles p where exists(select from daily) and public.is_active_user(p.id)
 union
 select p.id as uid,'/tarefas' as path from public.profiles p cross join hourly where public.is_active_user(p.id)
 union
 select target_user as uid,'/agenda' as path from agenda join claimed on notice_id=id
 union select owner_id,'/tarefas' from team
 )
 select distinct d.token::text,r.path from recipients r join public.push_devices d on d.user_id=r.uid where d.active
$function$
;
