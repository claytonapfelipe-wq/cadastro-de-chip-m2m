-- Atribuição direta usa o mesmo responsável do quadro, da produtividade e de "Só comigo".
create function public.assign_team_task(p_task uuid,p_target uuid,p_expected uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  t public.daily_tasks;
  notice uuid;
  link text := '/tarefas?foco='||p_task;
begin
  if actor is null or not public.is_active_admin(actor) then
    raise exception 'Somente administradores podem atribuir tarefas.' using errcode='42501';
  end if;
  select * into t from public.daily_tasks where id=p_task for update;
  if not found or t.personal or t.status<>'pendente' or not public.team_task_visible(t) then
    raise exception 'Tarefa indisponível. Atualize o quadro.';
  end if;
  if t.claimed_by is distinct from p_expected or t.claimed_by=p_target then
    raise exception 'Responsável alterado ou já atribuído. Atualize o quadro.';
  end if;
  if p_target is null or not public.is_active_user(p_target) then
    raise exception 'Escolha um colaborador ativo.';
  end if;
  if t.assigned_to is not null and t.assigned_to<>p_target then
    raise exception 'Esta tarefa tem uma atribuição fixa.';
  end if;
  update public.daily_tasks set claimed_by=p_target,claimed_at=now() where id=p_task;
  insert into public.admin_notices(title,body,scope,target_user,channels,created_by,href,private_notice)
    values('Tarefa atribuída a você',left(t.title,160),'um',p_target,array['web'],actor,link,true)
    returning id into notice;
  insert into public.admin_notice_reads(notice_id,user_id) values(notice,p_target);
  perform public.notify_ping('aviso_admin',p_target,'Tarefa atribuída a você','Abra a tarefa para conferir o prazo.',link);
  insert into public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
    values(actor,'tarefa_atribuida','daily_task',p_task,jsonb_build_object('claimed_by',t.claimed_by),
      jsonb_build_object('claimed_by',p_target,'notice_id',notice));
end $$;
revoke all on function public.assign_team_task(uuid,uuid,uuid) from public,anon;
grant execute on function public.assign_team_task(uuid,uuid,uuid) to authenticated;

create function public.expire_assignment_notice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.admin_notices set cancela_em=now()
    where target_user=old.claimed_by and href='/tarefas?foco='||old.id
      and cancela_em>now() and private_notice;
  return new;
end $$;
revoke all on function public.expire_assignment_notice() from public,anon,authenticated;
create trigger expire_assignment_notice after update of claimed_by,status on public.daily_tasks
 for each row when (old.claimed_by is not null and not old.personal and
 (old.claimed_by is distinct from new.claimed_by or new.status<>'pendente'))
 execute function public.expire_assignment_notice();
