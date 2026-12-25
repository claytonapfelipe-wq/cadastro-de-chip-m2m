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
    where id = v_id;
  end if;

  return v_id;
end $function$
;