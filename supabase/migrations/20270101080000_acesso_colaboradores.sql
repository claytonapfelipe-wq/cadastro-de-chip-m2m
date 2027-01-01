-- Verificação pessoal sem emitir prova para outra operação.
do $$
declare f text:=pg_get_functiondef('public.carblock_pin(jsonb)'::regprocedure);
begin
 if strpos(f,'elsif op=''approve'' then')=0 then raise exception 'Revisar função de PIN';end if;
 execute replace(f,'elsif op=''approve'' then',
 'elsif op=''verify_current'' then
    return jsonb_build_object(''status'',''ok'');
  elsif op=''approve'' then');
end $$;

create function carblock_security.end_disabled_sessions() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from carblock_security.sessions where uid=new.id;
 return new;
end $$;
create trigger end_disabled_sessions after update of active on public.profiles
 for each row when (old.active and not new.active) execute function carblock_security.end_disabled_sessions();

create function public.staff_access(actor uuid,targets uuid[],operation text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
 if not coalesce(public.is_active_admin(actor),false) or coalesce(cardinality(targets),0)=0
 or operation is null or operation not in ('block','password')
 or (operation='password' and cardinality(targets)<>1) then raise insufficient_privilege;end if;
 for u in select distinct unnest(targets) order by 1 loop
  perform 1 from public.profiles where id=u and (active or operation='password') for update;
  if not found or u=actor then raise insufficient_privilege;end if;
  perform 1 from public.user_roles where user_id=u and role='colaborador' for update;
  if not found or exists(select from public.user_roles where user_id=u and role='administrador') then raise insufficient_privilege;end if;
  if operation='block' then
   update public.profiles set active=false where id=u;
   insert into public.audit_log(actor_id,target_user_id,action,before_data,after_data)
   values(actor,u,'usuario_desativado','{"active":true}','{"active":false,"em_grupo":true}');
  else
   delete from carblock_security.sessions where uid=u;
  end if;
 end loop;
end $$;
revoke all on function public.staff_access(uuid,uuid[],text) from public,anon,authenticated;
grant execute on function public.staff_access(uuid,uuid[],text) to service_role;
