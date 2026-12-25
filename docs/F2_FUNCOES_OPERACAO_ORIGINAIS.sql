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
   where id = p_id and (claimed_by = v_uid or public.is_active_admin(v_uid));
end $function$
;