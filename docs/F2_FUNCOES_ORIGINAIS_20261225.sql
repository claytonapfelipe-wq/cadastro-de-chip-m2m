-- Cópias das funções antes da etapa Fase 2; NÃO executar sem revisar alterações posteriores.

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
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;
  if length(v_title) < 3 then
    raise exception 'Descreva a tarefa em pelo menos 3 caracteres.';
  end if;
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
    created_by, personal, repeat_kind, repeat_weekday, repeat_day, routine_key)
  values (
    v_title,
    nullif(btrim(coalesce(p_payload->>'detail','')),''),
    'manual', v_due, v_uid, v_uid, now(), v_uid, true, v_kind,
    v_weekday, v_day, encode(extensions.gen_random_bytes(8),'hex'))
  returning id into v_id;

  return v_id;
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
  delete from public.daily_tasks
  where id = p_id and personal and claimed_by = v_uid and status = 'pendente';
  if not found then
    raise exception 'Só é possível excluir uma anotação sua que ainda esteja em aberto.';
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
           (t.due_date < current_date and t.status='pendente') as atrasada
    from public.daily_tasks t
    where t.personal and t.claimed_by = v_uid
      and (p_incluir_concluidas or t.status = 'pendente')) x;
  return v;
end $function$;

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
    where case v_show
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
  from public.daily_tasks t;

  return jsonb_build_object(
    'rows', v_rows, 'counts', v_counts,
    'is_admin', public.is_active_admin(v_uid));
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
    created_by, personal, repeat_kind, repeat_weekday, repeat_day, routine_key)
  values (
    t.title, t.detail, t.kind, v_prox, t.claimed_by, t.claimed_by, now(),
    t.created_by, true, t.repeat_kind, t.repeat_weekday, t.repeat_day, t.routine_key)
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

-- update_personal_task
CREATE OR REPLACE FUNCTION public.update_personal_task(p_id uuid, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid();
begin
  update public.daily_tasks set
    title = coalesce(nullif(btrim(p_payload->>'title'),''), title),
    detail = case when p_payload ? 'detail' then nullif(btrim(p_payload->>'detail'),'') else detail end,
    due_date = coalesce(nullif(p_payload->>'due_date','')::date, due_date)
  where id = p_id and personal and claimed_by = v_uid and status='pendente';
  if not found then
    raise exception 'Só é possível editar uma anotação sua que ainda esteja em aberto.';
  end if;
end $function$;
