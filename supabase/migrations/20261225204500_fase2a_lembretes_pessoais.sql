-- Fase 2A: agenda pessoal e lembretes internos; nenhuma tarefa anterior excluída.
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS remind_time time;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS next_reminder_at timestamptz;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS reminder_interval_minutes integer NOT NULL DEFAULT 60;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS reminder_limit integer NOT NULL DEFAULT 3;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS reminders_sent integer NOT NULL DEFAULT 0;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS reminder_last_sent_at timestamptz;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES public.profiles(id);
ALTER TABLE public.daily_tasks ADD CONSTRAINT daily_tasks_reminder_interval_check CHECK (reminder_interval_minutes BETWEEN 15 AND 1440);
ALTER TABLE public.daily_tasks ADD CONSTRAINT daily_tasks_reminder_limit_check CHECK (reminder_limit BETWEEN 1 AND 20);
ALTER TABLE public.daily_tasks ADD CONSTRAINT daily_tasks_reminder_sent_check CHECK (reminders_sent >= 0);
-- Avisos particulares só podem ser lidos pelo destinatário.
ALTER TABLE public.admin_notices ADD COLUMN IF NOT EXISTS private_notice boolean NOT NULL DEFAULT false;
CREATE POLICY admin_notices_private_read ON public.admin_notices
 AS RESTRICTIVE FOR SELECT TO authenticated
 USING (private_notice IS FALSE OR target_user=auth.uid());
CREATE OR REPLACE FUNCTION public.list_admin_notices()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb;
begin
  if not public.is_active_admin(auth.uid()) then
    raise exception 'Acesso restrito a administradores.' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) into v
  from (
    select n.id, n.title, n.scope, n.channels, n.created_at, n.push_enviados,
           coalesce(t.full_name, t.username) as destino_nome,
           (select count(*) from public.admin_notice_reads l where l.notice_id = n.id) as recebedores,
           (select count(*) from public.admin_notice_reads l where l.notice_id = n.id and l.read_at is not null) as lidos
    from public.admin_notices n
    left join public.profiles t on t.id = n.target_user
    where n.created_at > now() - interval '60 days' AND NOT n.private_notice
    limit 40
  ) x;
  return v;
end $function$
;

DROP POLICY IF EXISTS daily_tasks_read ON public.daily_tasks;
CREATE POLICY daily_tasks_read ON public.daily_tasks FOR SELECT TO authenticated
 USING (public.is_active_user(auth.uid()) AND (personal IS FALSE OR created_by=auth.uid()));
-- AS RESTRICTIVE é obrigatório: a política legada daily_tasks_insert é FOR ALL
-- e concedia leitura de qualquer tarefa ao administrador (OR entre permissivas).
CREATE POLICY daily_tasks_personal_private_read ON public.daily_tasks
 AS RESTRICTIVE FOR SELECT TO authenticated
 USING (personal IS FALSE OR created_by=auth.uid());
CREATE POLICY daily_tasks_personal_private_update ON public.daily_tasks
 AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (personal IS FALSE OR created_by=auth.uid())
 WITH CHECK (personal IS FALSE OR created_by=auth.uid());



-- A função administrativa não deve editar lembretes particulares.
CREATE OR REPLACE FUNCTION public.save_task(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null or not public.is_active_admin(v_uid) then
    raise exception 'Apenas administradores criam tarefas.';
  end if;

  v_id := nullif(p_payload->>'id','')::uuid;

  if v_id is null then
    insert into public.daily_tasks
      (title, detail, kind, due_date, assigned_to, chip_id, created_by)
    values (
      btrim(p_payload->>'title'),
      nullif(btrim(coalesce(p_payload->>'detail','')),''),
      coalesce(nullif(p_payload->>'kind',''),'manual')::public.task_kind,
      coalesce(nullif(p_payload->>'due_date','')::date, current_date),
      nullif(p_payload->>'assigned_to','')::uuid,
      nullif(p_payload->>'chip_id','')::uuid,
      v_uid)
    returning id into v_id;
  else
    update public.daily_tasks set
      title = btrim(p_payload->>'title'),
      detail = nullif(btrim(coalesce(p_payload->>'detail','')),''),
      kind = coalesce(nullif(p_payload->>'kind',''),'manual')::public.task_kind,
      due_date = coalesce(nullif(p_payload->>'due_date','')::date, due_date),
      assigned_to = nullif(p_payload->>'assigned_to','')::uuid
    where id = v_id AND NOT personal;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tarefa da equipe não encontrada ou lembrete privado.' USING ERRCODE='42501'; END IF;
  end if;

  return v_id;
end $function$
;

-- claim_task
CREATE OR REPLACE FUNCTION public.claim_task(p_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid; v_antes uuid; v_nome text;
begin
  IF p_actor IS NOT NULL AND p_actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'O operador informado não corresponde à sessão.' USING ERRCODE='42501';
  END IF;
  v_uid := auth.uid();
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  IF EXISTS (SELECT 1 FROM public.daily_tasks
      WHERE id=p_id AND personal AND created_by IS DISTINCT FROM v_uid) THEN
    RAISE EXCEPTION 'Lembrete particular de outro colaborador.' USING ERRCODE='42501';
  END IF;
  select claimed_by into v_antes from public.daily_tasks
   where id = p_id and status = 'pendente' for update;
  if not found then
    raise exception 'Esta tarefa não está em aberto.';
  end if;

  IF v_antes IS NOT NULL AND v_antes <> v_uid
     AND NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Esta tarefa já está sendo atendida por outro colaborador.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.daily_tasks WHERE id=p_id
     AND (personal AND created_by IS DISTINCT FROM v_uid
          OR assigned_to IS NOT NULL AND assigned_to <> v_uid))
     AND NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Tarefa atribuída a outro colaborador.' USING ERRCODE='42501';
  END IF;
  update public.daily_tasks
     set claimed_by = v_uid, claimed_at = now()
   where id = p_id AND claimed_by IS DISTINCT FROM v_uid;

  if v_antes is not null and v_antes <> v_uid then
    select coalesce(full_name, username) into v_nome from public.profiles where id = v_antes;
    insert into public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_uid, 'tarefa_reassumida', 'daily_task', p_id,
      jsonb_build_object('claimed_by', v_antes, 'nome', v_nome),
      jsonb_build_object('claimed_by', v_uid));
    return jsonb_build_object('anterior', v_nome);
  end if;

  return jsonb_build_object('anterior', null);
end $function$
;

-- complete_task_with_result
CREATE OR REPLACE FUNCTION public.complete_task_with_result(p_task uuid, p_result text, p_activation date DEFAULT NULL::date, p_note text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t record; r record; v_uid uuid := auth.uid();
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
end $function$
;

-- release_task
CREATE OR REPLACE FUNCTION public.release_task(p_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid;
begin
  IF p_actor IS NOT NULL AND p_actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'O operador informado não corresponde à sessão.' USING ERRCODE='42501';
  END IF;
  v_uid := auth.uid();
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.' using errcode='42501';
  end if;

  update public.daily_tasks
     set claimed_by = null, claimed_at = null
   where id = p_id and (claimed_by = v_uid or public.is_active_admin(v_uid))
    AND (NOT personal OR created_by=v_uid);
end $function$
;

-- my_tasks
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
    where NOT t.personal AND case v_show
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
  from public.daily_tasks t WHERE NOT t.personal;

  return jsonb_build_object(
    'rows', v_rows, 'counts', v_counts,
    'is_admin', public.is_active_admin(v_uid));
end $function$;

-- my_personal_tasks
CREATE OR REPLACE FUNCTION public.my_personal_tasks(p_incluir_concluidas boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  select coalesce(jsonb_agg(x order by x.due_date, x.created_at),'[]'::jsonb) into v
  from (
    select t.id, t.title, t.detail, t.due_date, t.status::text, t.created_at,
           t.repeat_kind, t.repeat_weekday, t.repeat_day, t.done_note,
           t.remind_time::text AS remind_time, t.reminder_interval_minutes, t.reminder_limit, t.reminders_sent,
           (t.due_date < current_date and t.status='pendente') as atrasada
    from public.daily_tasks t
    where t.personal and t.claimed_by = v_uid
      and (p_incluir_concluidas or t.status = 'pendente')) x;
  return v;
end $function$;

-- create_personal_task
CREATE OR REPLACE FUNCTION public.create_personal_task(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_kind text := coalesce(nullif(p_payload->>'repeat',''),'uma_vez');
  v_weekday int := nullif(p_payload->>'weekday','')::int;
  v_day int := nullif(p_payload->>'month_day','')::int;
  v_due date := coalesce(nullif(p_payload->>'due_date','')::date, current_date);
  v_title text := btrim(coalesce(p_payload->>'title',''));
  v_time time := coalesce(nullif(p_payload->>'remind_time','')::time,time '09:00');
  v_interval integer := coalesce(nullif(p_payload->>'reminder_interval_minutes','')::integer,60);
  v_limit integer := coalesce(nullif(p_payload->>'reminder_limit','')::integer,3);
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;
  if length(v_title) < 3 then
    raise exception 'Descreva a tarefa em pelo menos 3 caracteres.';
  end if;
  IF v_interval NOT BETWEEN 15 AND 1440 OR v_limit NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Intervalo ou quantidade de avisos fora do limite.' USING ERRCODE='22023';
  END IF;
  if v_kind not in ('uma_vez','semanal','mensal') then
    raise exception 'Repetição inválida.';
  end if;
  if v_kind = 'semanal' and (v_weekday is null or v_weekday not between 0 and 6) then
    raise exception 'Escolha o dia da semana da rotina.';
  end if;
  if v_kind = 'mensal' and (v_day is null or v_day not between 1 and 28) then
    raise exception 'Escolha o dia do mês (1 a 28) da rotina.';
  end if;

  if v_kind = 'semanal' then
    v_due := v_due + ((v_weekday - extract(dow from v_due)::int + 7) % 7);
  elsif v_kind = 'mensal' then
    v_due := make_date(extract(year from v_due)::int, extract(month from v_due)::int, v_day);
    if v_due < current_date then
      v_due := (v_due + interval '1 month')::date;
    end if;
  end if;

  insert into public.daily_tasks (
    title, detail, kind, due_date, assigned_to, claimed_by, claimed_at,
    created_by, personal, repeat_kind, repeat_weekday, repeat_day, routine_key,
    remind_time, next_reminder_at, reminder_interval_minutes, reminder_limit)
  values (
    v_title,
    nullif(btrim(coalesce(p_payload->>'detail','')),''),
    'manual', v_due, v_uid, v_uid, now(), v_uid, true, v_kind,
    v_weekday, v_day, encode(extensions.gen_random_bytes(8),'hex'),
    v_time,((v_due + v_time) AT TIME ZONE 'America/Sao_Paulo'),v_interval,v_limit)
  returning id into v_id;

  return v_id;
end $function$;

-- update_personal_task
CREATE OR REPLACE FUNCTION public.update_personal_task(p_id uuid, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid();
 v_interval integer:=nullif(p_payload->>'reminder_interval_minutes','')::integer;
 v_limit integer:=nullif(p_payload->>'reminder_limit','')::integer;
 v_time time:=nullif(p_payload->>'remind_time','')::time;
begin
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
  IF (v_interval IS NOT NULL AND v_interval NOT BETWEEN 15 AND 1440)
    OR (v_limit IS NOT NULL AND v_limit NOT BETWEEN 1 AND 20) THEN
    RAISE EXCEPTION 'Intervalo ou quantidade de avisos fora do limite.' USING ERRCODE='22023';
  END IF;
  update public.daily_tasks set
    title = coalesce(nullif(btrim(p_payload->>'title'),''), title),
    detail = case when p_payload ? 'detail' then nullif(btrim(p_payload->>'detail'),'') else detail end,
    due_date = coalesce(nullif(p_payload->>'due_date','')::date, due_date),
    remind_time=coalesce(v_time,remind_time),
    reminder_interval_minutes=coalesce(v_interval,reminder_interval_minutes),
    reminder_limit=coalesce(v_limit,reminder_limit),
    next_reminder_at=CASE WHEN p_payload ? 'due_date' OR v_time IS NOT NULL THEN
      ((coalesce(nullif(p_payload->>'due_date','')::date,due_date) + coalesce(v_time,remind_time,time '09:00')) AT TIME ZONE 'America/Sao_Paulo')
      ELSE next_reminder_at END,
    reminders_sent=CASE WHEN p_payload ? 'due_date' OR v_time IS NOT NULL THEN 0 ELSE reminders_sent END
  where id = p_id and personal and claimed_by = v_uid and status='pendente';
  if not found then
    raise exception 'Só é possível editar uma anotação sua que ainda esteja em aberto.';
  end if;
end $function$;

-- delete_personal_task
CREATE OR REPLACE FUNCTION public.delete_personal_task(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid();
begin
  IF v_uid IS NULL OR NOT public.is_active_user(v_uid) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
  UPDATE public.daily_tasks SET status='cancelada',archived_at=now(),
    archived_by=v_uid,next_reminder_at=NULL
  WHERE id=p_id AND personal AND created_by=v_uid AND status='pendente';
  if not found then
    raise exception 'Só é possível cancelar um lembrete seu ainda em aberto.';
  end if;
end $function$;

-- rotina_proxima
CREATE OR REPLACE FUNCTION public.rotina_proxima(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t record; v_prox date;
begin
  select * into t from public.daily_tasks where id = p_id;
  if not found or not t.personal or t.repeat_kind is null or t.repeat_kind = 'uma_vez' then
    return;
  end if;

  if t.repeat_kind = 'semanal' then
    v_prox := t.due_date + 7;
  else
    v_prox := (t.due_date + interval '1 month')::date;
  end if;

  insert into public.daily_tasks (
    title, detail, kind, due_date, assigned_to, claimed_by, claimed_at,
    created_by, personal, repeat_kind, repeat_weekday, repeat_day, routine_key,
    remind_time,next_reminder_at,reminder_interval_minutes,reminder_limit)
  values (
    t.title, t.detail, t.kind, v_prox, t.claimed_by, t.claimed_by, now(),
    t.created_by, true, t.repeat_kind, t.repeat_weekday, t.repeat_day, t.routine_key,
    t.remind_time,((v_prox + coalesce(t.remind_time,time '09:00')) AT TIME ZONE 'America/Sao_Paulo'),
    t.reminder_interval_minutes,t.reminder_limit)
  on conflict (source_key) do nothing;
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
  IF p_actor IS NOT NULL AND p_actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'O operador informado não corresponde à sessão.' USING ERRCODE='42501';
  END IF;
  v_uid := auth.uid();
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;
  if not exists (select 1 from public.daily_tasks where id = p_id) then
    raise exception 'Tarefa não encontrada.';
  end if;

  IF EXISTS (SELECT 1 FROM public.daily_tasks
    WHERE id=p_id AND personal AND created_by IS DISTINCT FROM v_uid) THEN
    RAISE EXCEPTION 'Lembrete particular de outro colaborador.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.daily_tasks
    WHERE id=p_id AND
      (public.is_active_admin(v_uid) OR
       (NOT personal AND (claimed_by=v_uid OR
         (claimed_by IS NULL AND (assigned_to IS NULL OR assigned_to=v_uid))))
       OR (personal AND created_by=v_uid))) THEN
    RAISE EXCEPTION 'Esta tarefa não pertence a você.' USING ERRCODE='42501';
  END IF;
  if p_status = 'concluida' then
    -- Quem conclui assume para si: o registro é de autoria, não de posse.
    update public.daily_tasks
       set status='concluida', done_at=now(), done_by=v_uid,next_reminder_at=NULL,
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

-- log_task_audit
CREATE OR REPLACE FUNCTION public.log_task_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_acao text;
begin
  if tg_op='INSERT' then
    insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    values (new.created_by, 'tarefa_criada', 'daily_task', new.id,
      jsonb_build_object('title', new.title, 'kind', new.kind, 'due_date', new.due_date));
    return new;
  end if;

  if new.status is distinct from old.status and new.status='concluida' then
    insert into public.audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (new.done_by, 'tarefa_concluida', 'daily_task', new.id,
      jsonb_build_object('status', old.status, 'claimed_by', old.claimed_by),
      jsonb_build_object('status', new.status, 'note', new.done_note));
  elsif new.status is distinct from old.status and new.status='cancelada' then
    INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
    VALUES(new.archived_by,'lembrete_cancelado','daily_task',new.id,
      jsonb_build_object('status',old.status),jsonb_build_object('status',new.status));
  elsif new.personal AND (new.title IS DISTINCT FROM old.title OR new.detail IS DISTINCT FROM old.detail
         OR new.due_date IS DISTINCT FROM old.due_date OR new.remind_time IS DISTINCT FROM old.remind_time
         OR new.reminder_interval_minutes IS DISTINCT FROM old.reminder_interval_minutes
         OR new.reminder_limit IS DISTINCT FROM old.reminder_limit) THEN
    INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
    VALUES(auth.uid(),'lembrete_editado','daily_task',new.id,
      jsonb_build_object('title',old.title,'due_date',old.due_date,'time',old.remind_time),
      jsonb_build_object('title',new.title,'due_date',new.due_date,'time',new.remind_time));
  elsif new.status is distinct from old.status and new.status='pendente' then
    insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    values (coalesce(new.done_by, new.claimed_by), 'tarefa_reaberta', 'daily_task', new.id,
      jsonb_build_object('status', new.status));
  elsif new.claimed_by is distinct from old.claimed_by and new.claimed_by is not null then
    insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
    values (new.claimed_by, 'tarefa_assumida', 'daily_task', new.id,
      jsonb_build_object('claimed_by', new.claimed_by));
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.dispatch_personal_reminders()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record; v_sent integer:=0; v_notice uuid;
BEGIN
 IF auth.uid() IS NOT NULL OR session_user NOT IN ('postgres','supabase_admin') THEN
  RAISE EXCEPTION 'Rotina interna somente.' USING ERRCODE='42501';
 END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('carblock:lembretes-pessoais',0)) THEN
   RETURN jsonb_build_object('enviados',0,'motivo','outro lote em andamento');
 END IF;
 FOR r IN
  SELECT t.* FROM public.daily_tasks t JOIN public.profiles p ON p.id=t.created_by
  WHERE t.personal AND t.status='pendente' AND t.next_reminder_at<=now()
    AND t.reminders_sent<t.reminder_limit AND p.active
  ORDER BY t.next_reminder_at,t.id LIMIT 60 FOR UPDATE OF t SKIP LOCKED
 LOOP
   INSERT INTO public.admin_notices(title,body,scope,target_user,channels,created_by,href,cancela_em,private_notice)
   VALUES('Lembrete: '||left(r.title,140),
     coalesce(nullif(r.detail,''),'Você tem uma tarefa pendente na sua agenda.'),
     'um',r.created_by,ARRAY['web']::text[],r.created_by,'/agenda',now()+interval '7 days',true)
   RETURNING id INTO v_notice;
   INSERT INTO public.admin_notice_reads(notice_id,user_id)
   VALUES(v_notice,r.created_by);
   INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
   VALUES('lembrete',r.created_by,'Lembrete: '||left(r.title,140),'Confira sua agenda.','/agenda');
   UPDATE public.daily_tasks SET reminders_sent=reminders_sent+1,reminder_last_sent_at=now(),
     next_reminder_at=CASE WHEN reminders_sent+1>=reminder_limit THEN NULL
                       ELSE now()+make_interval(mins=>reminder_interval_minutes) END
    WHERE id=r.id;
   v_sent:=v_sent+1;
 END LOOP;
 RETURN jsonb_build_object('avisos_internos',v_sent);
END $function$;
REVOKE ALL ON FUNCTION public.dispatch_personal_reminders() FROM PUBLIC,anon,authenticated;
SELECT cron.schedule('carblock_lembretes_pessoais_minuto','* * * * *',
 'SELECT public.dispatch_personal_reminders()');
