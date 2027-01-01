begin;
do $$
declare a uuid; ids uuid[];
begin
 select id into strict a from public.profiles where public.is_active_admin(id) limit 1;
 select array_agg(id) into ids from public.profiles where active and not public.is_active_admin(id) and exists(select from public.user_roles where user_id=profiles.id and role='colaborador');
 assert cardinality(ids)>0;
 assert not has_function_privilege('authenticated','public.staff_access(uuid,uuid[],text)','execute');
 begin perform public.staff_access(ids[1],ids,'block');raise exception 'acesso';exception when insufficient_privilege then null;end;
 begin perform public.staff_access(a,ids||a,'block');raise exception 'admin';exception when insufficient_privilege then null;end;
 perform public.staff_access(a,array[ids[1]],'password');
 perform public.staff_access(a,ids,'block');
 assert not exists(select from public.profiles where id=any(ids) and active);
 assert not exists(select from carblock_security.sessions where uid=any(ids));
 assert public.is_active_admin(a);
end $$;
rollback;
