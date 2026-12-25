-- Fase 2B. Aplicação MANUAL pelo proprietário, após a Fase 2A (7e9e779).
-- Não executada no Supabase externo. Não altera linhas existentes nem cron/configuração.
BEGIN;
ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS personal_revision integer NOT NULL DEFAULT 1;

CREATE TABLE public.personal_task_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL REFERENCES public.daily_tasks(id),
 owner_id uuid NOT NULL REFERENCES public.profiles(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),
 actor_name text NOT NULL,
 action text NOT NULL,
 reason text,
 before_data jsonb,
 after_data jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.personal_task_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.personal_task_history TO authenticated;
-- Inclusões somente pelos triggers SECURITY DEFINER; nem service_role escreve histórico.
ALTER TABLE public.personal_task_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY personal_task_history_owner_read ON public.personal_task_history
 FOR SELECT TO authenticated
 USING (owner_id=auth.uid() AND public.is_active_user(auth.uid()));
CREATE INDEX personal_task_history_task_time ON public.personal_task_history(task_id,created_at,id);
CREATE INDEX personal_task_history_owner ON public.personal_task_history(owner_id);
CREATE INDEX personal_task_history_actor ON public.personal_task_history(actor_id);
CREATE TRIGGER personal_task_history_immutable BEFORE UPDATE OR DELETE ON public.personal_task_history
 FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
CREATE TRIGGER personal_task_history_no_truncate BEFORE TRUNCATE ON public.personal_task_history
 FOR EACH STATEMENT EXECUTE FUNCTION public.audit_log_append_only();

-- Trigger INVOKER: chamadas diretas como authenticated (inclusive administrador)
-- não podem se passar por uma RPC SECURITY DEFINER alterando GUCs.
CREATE FUNCTION public.guard_personal_task_2b() RETURNS trigger
 LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_edit boolean; v_owner name;
BEGIN
 IF TG_OP='INSERT' THEN
   IF NOT NEW.personal THEN RETURN NEW; END IF;
 ELSE
   IF NOT OLD.personal AND NOT NEW.personal THEN RETURN NEW; END IF;
 END IF;
 SELECT pg_get_userbyid(relowner) INTO v_owner FROM pg_class WHERE oid='public.daily_tasks'::regclass;
 IF current_user IS DISTINCT FROM v_owner THEN
   RAISE EXCEPTION 'Use as operações da agenda para alterar lembretes.' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' THEN
   IF auth.uid() IS NULL OR NOT public.is_active_user(auth.uid()) OR NEW.created_by IS DISTINCT FROM auth.uid()
      OR NEW.assigned_to IS DISTINCT FROM auth.uid() OR NEW.claimed_by IS DISTINCT FROM auth.uid() THEN
     RAISE EXCEPTION 'Lembrete privado: acesso negado.' USING ERRCODE='42501';
   END IF;
   RETURN NEW;
 END IF;
 IF NEW.personal IS DISTINCT FROM OLD.personal OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR NEW.id IS DISTINCT FROM OLD.id THEN
   RAISE EXCEPTION 'Não é permitido transferir ou tornar público um lembrete.' USING ERRCODE='42501';
 END IF;
 v_edit := ROW(NEW.title,NEW.detail,NEW.due_date,NEW.remind_time,NEW.repeat_kind,NEW.repeat_weekday,
    NEW.repeat_day,NEW.reminder_interval_minutes,NEW.reminder_limit)
 IS DISTINCT FROM ROW(OLD.title,OLD.detail,OLD.due_date,OLD.remind_time,OLD.repeat_kind,OLD.repeat_weekday,
    OLD.repeat_day,OLD.reminder_interval_minutes,OLD.reminder_limit);
 -- Disparo interno da Fase 2A: exclusivamente contadores/horário do próximo aviso.
 IF auth.uid() IS NULL THEN
   IF (to_jsonb(NEW)-ARRAY['reminders_sent','reminder_last_sent_at','next_reminder_at'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['reminders_sent','reminder_last_sent_at','next_reminder_at']) THEN
     RAISE EXCEPTION 'Rotina interna não pode editar lembretes.' USING ERRCODE='42501';
   END IF;
   RETURN NEW;
 END IF;
 IF NOT public.is_active_user(auth.uid()) OR OLD.created_by IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION 'Lembrete privado: acesso negado.' USING ERRCODE='42501';
 END IF;
 IF v_edit THEN
   IF OLD.status <> 'pendente' OR NEW.status <> 'pendente'
      OR length(btrim(coalesce(current_setting('app.personal_task_reason',true),''))) NOT BETWEEN 1 AND 600
      OR current_setting('app.personal_task_edit_id',true) IS DISTINCT FROM OLD.id::text THEN
     RAISE EXCEPTION 'Edição somente pela agenda, com justificativa, em lembrete pendente.' USING ERRCODE='42501';
   END IF;
 END IF;
 -- Versão controlada no banco, inclusive mudanças de estado e posse.
 IF (to_jsonb(NEW)-ARRAY['personal_revision','reminders_sent','reminder_last_sent_at','next_reminder_at'])
    IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['personal_revision','reminders_sent','reminder_last_sent_at','next_reminder_at']) THEN
   NEW.personal_revision := OLD.personal_revision+1;
 ELSE NEW.personal_revision := OLD.personal_revision;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_personal_task_2b() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER a_guard_personal_task_2b BEFORE INSERT OR UPDATE ON public.daily_tasks
 FOR EACH ROW EXECUTE FUNCTION public.guard_personal_task_2b();

CREATE OR REPLACE FUNCTION public.update_personal_task(p_id uuid,p_payload jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
 u uuid:=auth.uid(); t public.daily_tasks; n public.daily_tasks;
 v_reason text:=btrim(coalesce(p_payload->>'reason',''));
 v_reagendar boolean;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR EXISTS(
   SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN
    ('title','detail','due_date','remind_time','repeat','weekday','month_day','reminder_interval_minutes','reminder_limit','reason','expected_revision')) THEN
   RAISE EXCEPTION 'Campos de edição inválidos.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO t FROM public.daily_tasks WHERE id=p_id AND personal AND created_by=u FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Lembrete não encontrado ou não pertence a você.' USING ERRCODE='42501'; END IF;
 IF t.status<>'pendente' THEN RAISE EXCEPTION 'Só é possível editar lembrete pendente.' USING ERRCODE='22023'; END IF;
 IF NOT (p_payload ? 'expected_revision') OR (p_payload->>'expected_revision')::integer IS DISTINCT FROM t.personal_revision THEN
   RAISE EXCEPTION 'Este lembrete mudou. Atualize a agenda e abra o formulário novamente.' USING ERRCODE='40001';
 END IF;
 IF length(v_reason) NOT BETWEEN 1 AND 600 THEN RAISE EXCEPTION 'Informe a justificativa (até 600 caracteres).' USING ERRCODE='22023'; END IF;
 n:=t;
 n.title:=CASE WHEN p_payload ? 'title' THEN btrim(p_payload->>'title') ELSE t.title END;
 n.detail:=CASE WHEN p_payload ? 'detail' THEN nullif(btrim(p_payload->>'detail'),'') ELSE t.detail END;
 n.due_date:=CASE WHEN p_payload ? 'due_date' THEN (p_payload->>'due_date')::date ELSE t.due_date END;
 n.remind_time:=CASE WHEN p_payload ? 'remind_time' THEN (p_payload->>'remind_time')::time ELSE t.remind_time END;
 n.repeat_kind:=CASE WHEN p_payload ? 'repeat' THEN p_payload->>'repeat' ELSE t.repeat_kind END;
 n.repeat_weekday:=CASE WHEN p_payload ? 'weekday' THEN (p_payload->>'weekday')::int ELSE t.repeat_weekday END;
 n.repeat_day:=CASE WHEN p_payload ? 'month_day' THEN (p_payload->>'month_day')::int ELSE t.repeat_day END;
 n.reminder_interval_minutes:=CASE WHEN p_payload ? 'reminder_interval_minutes' THEN (p_payload->>'reminder_interval_minutes')::int ELSE t.reminder_interval_minutes END;
 n.reminder_limit:=CASE WHEN p_payload ? 'reminder_limit' THEN (p_payload->>'reminder_limit')::int ELSE t.reminder_limit END;
 IF n.title IS NULL OR length(n.title) NOT BETWEEN 3 AND 160 OR length(coalesce(n.detail,''))>600
    OR n.due_date IS NULL OR n.remind_time IS NULL
    OR n.reminder_interval_minutes IS NULL OR n.reminder_interval_minutes NOT BETWEEN 15 AND 1440
    OR n.reminder_limit IS NULL OR n.reminder_limit NOT BETWEEN 1 AND 20
    OR n.repeat_kind IS NULL OR n.repeat_kind NOT IN ('uma_vez','semanal','mensal') THEN
   RAISE EXCEPTION 'Título, anotação, data, horário, repetição ou avisos inválidos.' USING ERRCODE='22023';
 END IF;
 IF (p_payload ? 'remind_time') AND (p_payload->>'remind_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
   RAISE EXCEPTION 'Horário inválido.' USING ERRCODE='22023';
 END IF;
 IF n.repeat_kind='semanal' THEN
   IF n.repeat_weekday IS NULL OR n.repeat_weekday NOT BETWEEN 0 AND 6 THEN RAISE EXCEPTION 'Escolha o dia da semana.' USING ERRCODE='22023'; END IF;
   n.repeat_day:=NULL;
   n.due_date:=n.due_date+((n.repeat_weekday-extract(dow FROM n.due_date)::int+7)%7);
 ELSIF n.repeat_kind='mensal' THEN
   IF n.repeat_day IS NULL OR n.repeat_day NOT BETWEEN 1 AND 28 THEN RAISE EXCEPTION 'Escolha o dia do mês (1 a 28).' USING ERRCODE='22023'; END IF;
   n.repeat_weekday:=NULL;
   n.due_date:=make_date(extract(year FROM n.due_date)::int,extract(month FROM n.due_date)::int,n.repeat_day);
   IF n.due_date<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN n.due_date:=(n.due_date+interval '1 month')::date; END IF;
 ELSE n.repeat_day:=NULL; n.repeat_weekday:=NULL;
 END IF;
 v_reagendar:=ROW(n.due_date,n.remind_time,n.repeat_kind,n.repeat_weekday,n.repeat_day)
   IS DISTINCT FROM ROW(t.due_date,t.remind_time,t.repeat_kind,t.repeat_weekday,t.repeat_day);
 PERFORM set_config('app.personal_task_reason',v_reason,true);
 PERFORM set_config('app.personal_task_edit_id',p_id::text,true);
 UPDATE public.daily_tasks SET title=n.title,detail=n.detail,due_date=n.due_date,remind_time=n.remind_time,
  repeat_kind=n.repeat_kind,repeat_weekday=n.repeat_weekday,repeat_day=n.repeat_day,
  reminder_interval_minutes=n.reminder_interval_minutes,reminder_limit=n.reminder_limit,
  reminders_sent=CASE WHEN v_reagendar THEN 0 ELSE t.reminders_sent END,
  reminder_last_sent_at=CASE WHEN v_reagendar THEN NULL ELSE t.reminder_last_sent_at END,
  next_reminder_at=CASE WHEN v_reagendar THEN ((n.due_date+n.remind_time) AT TIME ZONE 'America/Sao_Paulo') ELSE t.next_reminder_at END
 WHERE id=p_id;
 PERFORM set_config('app.personal_task_reason','',true);
 PERFORM set_config('app.personal_task_edit_id','',true);
END $$;
REVOKE ALL ON FUNCTION public.update_personal_task(uuid,jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.update_personal_task(uuid,jsonb) TO authenticated;

CREATE FUNCTION public.capture_personal_task_history_2b() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a text; b jsonb; v_actor uuid; v_name text; v_reason text;
BEGIN
 IF NOT NEW.personal THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN a:='criado';
 ELSE
   b:=to_jsonb(OLD);
   IF NEW.status IS DISTINCT FROM OLD.status THEN
     a:=CASE NEW.status WHEN 'concluida' THEN 'concluido' WHEN 'cancelada' THEN 'cancelado' ELSE 'reaberto' END;
   ELSIF ROW(NEW.due_date,NEW.remind_time,NEW.repeat_kind,NEW.repeat_weekday,NEW.repeat_day)
      IS DISTINCT FROM ROW(OLD.due_date,OLD.remind_time,OLD.repeat_kind,OLD.repeat_weekday,OLD.repeat_day) THEN a:='reagendado';
   ELSIF ROW(NEW.title,NEW.detail,NEW.reminder_interval_minutes,NEW.reminder_limit)
      IS DISTINCT FROM ROW(OLD.title,OLD.detail,OLD.reminder_interval_minutes,OLD.reminder_limit) THEN a:='editado';
   ELSE RETURN NEW; END IF;
 END IF;
 v_actor:=coalesce(auth.uid(),NEW.created_by);
 SELECT coalesce(nullif(full_name,''),username) INTO v_name FROM public.profiles WHERE id=v_actor;
 v_reason:=CASE WHEN a IN ('editado','reagendado') THEN nullif(current_setting('app.personal_task_reason',true),'') ELSE NEW.done_note END;
 INSERT INTO public.personal_task_history(task_id,owner_id,actor_id,actor_name,action,reason,before_data,after_data)
 VALUES(NEW.id,NEW.created_by,v_actor,coalesce(v_name,'Usuário'),a,v_reason,b,to_jsonb(NEW));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_personal_task_history_2b() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER capture_personal_task_history_2b AFTER INSERT OR UPDATE ON public.daily_tasks
 FOR EACH ROW EXECUTE FUNCTION public.capture_personal_task_history_2b();

-- Mantém exatamente o contrato 2A, mas leitura pelo criador, não pela posse.
CREATE OR REPLACE FUNCTION public.my_personal_tasks(p_incluir_concluidas boolean DEFAULT false)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid:=auth.uid(); v jsonb;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(x ORDER BY x.due_date,x.created_at),'[]'::jsonb) INTO v FROM (
   SELECT t.id,t.title,t.detail,t.due_date,t.status::text,t.created_at,t.repeat_kind,t.repeat_weekday,t.repeat_day,t.done_note,
    t.remind_time::text,t.reminder_interval_minutes,t.reminder_limit,t.reminders_sent,t.personal_revision,
    (t.due_date<(now() AT TIME ZONE 'America/Sao_Paulo')::date AND t.status='pendente') AS atrasada
   FROM public.daily_tasks t WHERE t.personal AND t.created_by=u AND (p_incluir_concluidas OR t.status='pendente')
 ) x;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.my_personal_tasks(boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.my_personal_tasks(boolean) TO authenticated;
CREATE FUNCTION public.personal_task_history_list(p_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid:=auth.uid(); v jsonb;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) OR NOT EXISTS(
   SELECT 1 FROM public.daily_tasks WHERE id=p_id AND personal AND created_by=u) THEN
   RAISE EXCEPTION 'Lembrete não encontrado ou não pertence a você.' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.created_at,h.id),'[]'::jsonb) INTO v
 FROM public.personal_task_history h WHERE h.task_id=p_id AND h.owner_id=u;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.personal_task_history_list(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.personal_task_history_list(uuid) TO authenticated;

-- Auditoria da equipe 2A preservada; registros anteriores não são alterados.
CREATE OR REPLACE FUNCTION public.log_task_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_acao text;
begin
  -- Histórico pessoal novo é privado; nunca inserir seu conteúdo no log global.
  IF NEW.personal THEN RETURN NEW; END IF;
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


COMMIT;
