-- Requer administrador e colaborador ativos. A transação reverte inclusive os avisos.
begin;
do $$
declare a uuid; b uuid; tid uuid;
begin
 select id into strict a from public.profiles where public.is_active_admin(id) limit 1;
 select id into strict b from public.profiles where public.is_active_user(id) and not public.is_active_admin(id) limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 tid:=public.save_task('{"title":"Teste transacional de atribuição"}');
 perform public.assign_team_task(tid,b,null);
 begin
   perform public.assign_team_task(tid,a,null);
   raise exception 'aceitou conflito';
 exception when others then if sqlerrm not like 'Responsável alterado%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',b::text,true);
 if not exists(select from jsonb_array_elements(public.my_admin_notices()) x where x->>'href'='/tarefas?foco='||tid)
 or not exists(select from jsonb_array_elements(public.my_tasks('{"situacao":"minhas"}')->'rows') x where x->>'id'=tid::text) then raise exception 'sem aviso ou tarefa';end if;
 begin
   perform public.assign_team_task(tid,a,b);
   raise exception 'sem controle';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.assign_team_task(tid,a,b);
 perform set_config('request.jwt.claim.sub',b::text,true);
 if exists(select from jsonb_array_elements(public.my_admin_notices()) x where x->>'href'='/tarefas?foco='||tid) then raise exception 'aviso antigo';end if;
perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.release_task(tid,a);
 if exists(select from jsonb_array_elements(public.my_admin_notices()) x where x->>'href'='/tarefas?foco='||tid) then raise exception 'aviso após devolver';end if;
 perform public.assign_team_task(tid,a,null);
 perform public.set_task_status(tid,'concluida',null,a);
 if exists(select from jsonb_array_elements(public.my_admin_notices()) x where x->>'href'='/tarefas?foco='||tid) then raise exception 'aviso após terminar';end if;
end $$;select true as ok;rollback;
