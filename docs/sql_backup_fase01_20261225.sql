-- Cópia das definições originais em 25/12/2026, NÃO executar integralmente sem avaliar as alterações posteriores.
-- alertar_tarefas_pendentes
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
    from public.daily_tasks where status='pendente' and not personal;

  if v_n = 0 then
    return jsonb_build_object('enviadas',0,'motivo','nenhuma tarefa em aberto');
  end if;

  select coalesce(string_agg('• ' || title ||
           case when due_date < current_date then ' (atrasada)' else '' end,
           chr(10) order by due_date, title), '')
    into v_linhas
    from public.daily_tasks where status='pendente' and not personal;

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
end $function$;

-- chips_ativar_no_vinculo_revendedor
CREATE OR REPLACE FUNCTION public.chips_ativar_no_vinculo_revendedor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date;
begin
  -- A vinculação de um INATIVO nunca deve ativá-lo implicitamente:
  -- ativação exige confirmação explícita do colaborador (e operação externa).
  -- Mantém o comportamento anterior para chips aguardando ativação.
  if new.reseller_id is not null
     and (old.reseller_id is distinct from new.reseller_id)
     and new.status = 'aguardando_ativacao'
  then
    v_data := coalesce(new.purchase_date, v_hoje);
    if v_data > v_hoje then
      v_data := v_hoje;
    end if;

    new.status := 'ativo';
    new.activation_date := coalesce(new.activation_date, v_data);
  end if;

  return new;
end $function$;

-- claim_task
CREATE OR REPLACE FUNCTION public.claim_task(p_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid; v_antes uuid; v_nome text;
begin
  v_uid := coalesce(p_actor, auth.uid());
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  select claimed_by into v_antes from public.daily_tasks
   where id = p_id and status = 'pendente' for update;
  if not found then
    raise exception 'Esta tarefa não está em aberto.';
  end if;

  update public.daily_tasks
     set claimed_by = v_uid, claimed_at = now()
   where id = p_id;

  if v_antes is not null and v_antes <> v_uid then
    select coalesce(full_name, username) into v_nome from public.profiles where id = v_antes;
    insert into public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_uid, 'tarefa_reassumida', 'daily_task', p_id,
      jsonb_build_object('claimed_by', v_antes, 'nome', v_nome),
      jsonb_build_object('claimed_by', v_uid));
    return jsonb_build_object('anterior', v_nome);
  end if;

  return jsonb_build_object('anterior', null);
end $function$;

-- complete_task_with_result
CREATE OR REPLACE FUNCTION public.complete_task_with_result(p_task uuid, p_result text, p_activation date DEFAULT NULL::date, p_note text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record; r record; v_uid uuid := coalesce(p_actor, auth.uid());
  v_action text; v_acao text;
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.' using errcode='42501';
  end if;
  if p_result not in ('cancelado','nao_cancelado','reativado') then
    raise exception 'Resultado inválido.' using errcode='22023';
  end if;

  select * into t from public.daily_tasks where id = p_task for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode='P0002'; end if;
  if t.status = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode='22023'; end if;

  if t.chip_id is null then
    perform public.set_task_status(p_task,'concluida',p_note,v_uid);
    return jsonb_build_object('ok',true,'acao',null);
  end if;

  select id, revision, status, cancellation_effective_at, reactivation_requested_at
    into r from public.chips where id = t.chip_id for update;

  if r.status = 'em_cancelamento' then
    -- o caminho oficial da conferência: grava histórico e resolve a tentativa
    if p_result = 'reativado' then
      raise exception 'O chip está em cancelamento; use "não cancelou" ou confirme o cancelamento.' using errcode='22023';
    end if;
    perform public.conference_check(t.chip_id, r.revision,
      case when p_result='cancelado' then 'cancelado' else 'nao_cancelado' end,
      null, p_note, true);
    v_acao := case when p_result='cancelado' then 'chip_cancelado' else 'chip_nao_cancelado' end;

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
end $function$;

-- dispatch_email_queue
CREATE OR REPLACE FUNCTION public.dispatch_email_queue(p_limit integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'net'
AS $function$
declare
  v_senha text; v_segredo text; v_cfg jsonb; v_bridge text;
  v_de text; v_nome text; v_r record; v_req bigint;
  v_n int := 0; v_teto int;
begin
  -- um disparo por vez
  if not pg_try_advisory_xact_lock(hashtextextended('carblock:email_queue',0)) then
    return jsonb_build_object('enfileirados',0,'motivo','outro disparo em andamento');
  end if;

  -- a ponte não aceita rajada: no máximo 5 por rodada
  v_teto := least(coalesce(p_limit,5), 5);

  select value into v_cfg from public.app_settings where key='smtp';
  select decrypted_secret into v_senha from vault.decrypted_secrets where name='carblock_smtp_pass';
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name='carblock_email_bridge_secret';

  if v_cfg is null or coalesce(v_cfg->>'host','') = '' then
    return jsonb_build_object('enviados', 0, 'motivo', 'O servidor SMTP não está configurado.');
  end if;
  if v_senha is null then
    return jsonb_build_object('enviados', 0, 'motivo', 'A senha da caixa de e-mail não está guardada.');
  end if;
  if v_segredo is null then
    return jsonb_build_object('enviados', 0, 'motivo', 'O segredo da ponte não está no cofre.');
  end if;

  v_bridge := coalesce(v_cfg->>'bridge_url','');
  if v_bridge = '' then
    return jsonb_build_object('enviados', 0, 'motivo', 'A ponte de envio não está ligada.');
  end if;

  v_de := coalesce(nullif(v_cfg->>'from',''), v_cfg->>'user');
  v_nome := coalesce(nullif(v_cfg->>'from_name',''), 'CarBlock Rastreadores');

  for v_r in
    select o.id, o.title, o.body, p.email
    from public.notification_outbox o
    join public.profiles p on p.id = o.user_id
    where o.status='pendente' and o.channel='email'
    order by o.created_at
    limit v_teto
  loop
    if v_r.email is null or btrim(v_r.email) = '' then
      perform public.mark_notification_sent(v_r.id, false, 'Destinatário sem e-mail.');
      continue;
    end if;

    v_req := net.http_post(
      url := v_bridge,
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-carblock-secret', v_segredo),
      body := jsonb_build_object(
        'host', v_cfg->>'host',
        'port', coalesce((v_cfg->>'port')::int, 465),
        'secure', coalesce((v_cfg->>'secure')::boolean, true),
        'user', v_cfg->>'user',
        'pass', v_senha,
        'from', v_nome || ' <' || v_de || '>',
        'to', v_r.email,
        'subject', v_r.title,
        'text', coalesce(v_r.body, '')),
      timeout_milliseconds := 20000);

    insert into public.notification_dispatch (outbox_id, request_id) values (v_r.id, v_req);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('enfileirados', v_n, 'teto', v_teto);
end $function$;

-- enviar_fila_email
CREATE OR REPLACE FUNCTION public.enviar_fila_email(p_limit integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_disp jsonb;
  v_rec jsonb;
begin
  -- 1) manda o que está na fila (a própria função já limita a 5)
  begin
    v_disp := public.dispatch_email_queue(p_limit);
  exception when others then
    v_disp := jsonb_build_object('erro', SQLERRM);
  end;

  -- 2) lê a resposta da ponte e marca enviado/falhou
  begin
    v_rec := public.reconcile_email_dispatch();
  exception when others then
    v_rec := jsonb_build_object('erro', SQLERRM);
  end;

  return jsonb_build_object('disparo', v_disp, 'reconciliacao', v_rec);
end $function$;

-- gerar_avisos_estoque
CREATE OR REPLACE FUNCTION public.gerar_avisos_estoque()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rec record; v_total int := 0; v_itens jsonb := '[]'::jsonb;
  v_title text; v_body text; v_ultimo timestamptz;
  v_jornada jsonb; v_exp text;
begin
  v_jornada := public.jornada_hoje();
  v_exp := v_jornada->>'expediente';
  if v_exp not in ('atendendo') then
    return jsonb_build_object('gerados',0,'motivo','fora do expediente: '||coalesce(v_exp,'?'));
  end if;

  for v_rec in
    select * from public.stock_pairs_state() where precisa_aviso
     order by supplier_name, carrier_name
  loop
    select max(sent_at) into v_ultimo
      from public.stock_alert_log where alert_key=v_rec.alert_key;
    if v_ultimo is not null and v_ultimo > now() - interval '2 hours' then
      continue;
    end if;

    v_title := (case v_rec.situacao when 'zerado' then 'Estoque ZERADO: '
                                    else 'Estoque baixo: ' end)
               || v_rec.carrier_name || ' — ' || v_rec.supplier_name;
    v_body := (case when v_rec.situacao='zerado' then 'Não há nenhuma linha disponível.'
                    else format('Restam %s de %s linhas.', v_rec.estoque, v_rec.minimo) end)
              || format(' Sugestão: comprar %s. Contato: %s.',
                        v_rec.falta + v_rec.minimo,
                        coalesce(v_rec.contact_name,'sem contato cadastrado'));

    insert into public.admin_notices (title, body, scope, target_user, channels, created_by, href)
    select v_title, v_body, 'um', pr.id, array['web'], pr.id, '/estoque'
      from public.profiles pr
     where public.is_active_user(pr.id);

    insert into public.realtime_pings (kind, target_user, title, body, href)
    values ('estoque', null, v_title, v_body, '/estoque');

    insert into public.stock_alert_log (alert_key) values (v_rec.alert_key);

    v_total := v_total + 1;
    v_itens := v_itens || jsonb_build_object(
      'alert_key',v_rec.alert_key,'supplier',v_rec.supplier_name,
      'carrier',v_rec.carrier_name,'estoque',v_rec.estoque,'minimo',v_rec.minimo);
  end loop;

  return jsonb_build_object('gerados',v_total,'itens',v_itens);
end $function$;

-- mark_notification_sent
CREATE OR REPLACE FUNCTION public.mark_notification_sent(p_id bigint, p_ok boolean, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.notification_outbox
     set status = case when p_ok then 'enviado' else 'falhou' end,
         sent_at = case when p_ok then now() else sent_at end,
         error = p_error
   where id = p_id;
end $function$;

-- notify_new_task
CREATE OR REPLACE FUNCTION public.notify_new_task(p_task uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid; v_t record; v_n int := 0; v_r record; v_envio jsonb;
begin
  v_uid := coalesce(p_actor, auth.uid());
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  select title, detail into v_t from public.daily_tasks where id = p_task;
  if not found then raise exception 'Tarefa não encontrada.'; end if;

  for v_r in select * from public.notification_recipients('email') loop
    insert into public.notification_outbox (channel, user_id, title, body, data)
    values ('email', v_r.user_id,
            v_t.title,
            coalesce(v_t.detail,'') || chr(10) || chr(10) ||
              'Abra o sistema em https://chipcarblock.com.br/tarefas',
            jsonb_build_object('url','/tarefas','tipo','nova_tarefa','task_id',p_task));
    v_n := v_n + 1;
  end loop;

  v_envio := public.dispatch_email_queue(50);
  return jsonb_build_object('destinatarios', v_n, 'disparo', v_envio);
end $function$;

-- reconcile_email_dispatch
CREATE OR REPLACE FUNCTION public.reconcile_email_dispatch()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net'
AS $function$
declare
  r record;
  v_ok int := 0;
  v_fail int := 0;
  v_codigo int;
  v_corpo text;
begin
  for r in
    select d.id, d.outbox_id, d.request_id
    from public.notification_dispatch d
    join public.notification_outbox o on o.id = d.outbox_id
    where o.status = 'pendente' and d.request_id is not null
  loop
    select status_code, content into v_codigo, v_corpo
      from net._http_response where id = r.request_id;
    if v_codigo is null then continue; end if;

    if v_codigo = 200 then
      perform public.mark_notification_sent(r.outbox_id, true, null);
      v_ok := v_ok + 1;
    else
      perform public.mark_notification_sent(r.outbox_id, false, left(coalesce(v_corpo,''),300));
      v_fail := v_fail + 1;
    end if;
  end loop;
  return jsonb_build_object('enviados', v_ok, 'falhas', v_fail);
end $function$;

-- release_task
CREATE OR REPLACE FUNCTION public.release_task(p_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid;
begin
  v_uid := coalesce(p_actor, auth.uid());
  if v_uid is null then raise exception 'Acesso negado.'; end if;

  update public.daily_tasks
     set claimed_by = null, claimed_at = null
   where id = p_id and (claimed_by = v_uid or public.is_active_admin(v_uid));
end $function$;

-- set_task_status
CREATE OR REPLACE FUNCTION public.set_task_status(p_id uuid, p_status text, p_note text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid;
begin
  v_uid := coalesce(p_actor, auth.uid());
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;
  if not exists (select 1 from public.daily_tasks where id = p_id) then
    raise exception 'Tarefa não encontrada.';
  end if;

  if p_status = 'concluida' then
    -- Quem conclui assume para si: o registro é de autoria, não de posse.
    update public.daily_tasks
       set status='concluida', done_at=now(), done_by=v_uid,
           claimed_by=coalesce(claimed_by, v_uid),
           claimed_at=coalesce(claimed_at, now()),
           done_note=nullif(btrim(coalesce(p_note,'')),'')
     where id = p_id;
  elsif p_status = 'pendente' then
    update public.daily_tasks
       set status='pendente', done_at=null, done_by=null, done_note=null
     where id = p_id;
  else
    raise exception 'Situação inválida.';
  end if;
end $function$;

-- sync_daily_tasks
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
  v_uid := coalesce(p_actor, auth.uid());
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
    select c.id, c.iccid, c.msisdn, ca.name, 'reativacao', 'conferir_reativacao',
           'Conferir reativação: '
    from public.chips c left join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'reativacao_solicitada'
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
end $function$;
