begin;
do $$
declare u uuid; d jsonb; k uuid:=gen_random_uuid(); s text:='teste_'||k;
begin
 select id into strict u from public.profiles where active and public.is_active_admin(id) limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 d:=public.audit_directory();
 assert not exists(select from public.profiles p where not exists(select from jsonb_array_elements(d) x where x->>'id'=p.id::text));
 assert not exists(select from public.audit_log a where actor_id is not null and not exists(select from jsonb_array_elements(d) x where x->>'id'=a.actor_id::text));
 insert into cb_fleet.events(actor,op,target,snapshot) values(u,'save',k,'{"platform":2500}'),(u,'save',k,'{"platform":3000}');
 assert exists(select from public.audit_log where actor_id=u and entity_id=k and before_data->>'platform'='2500' and after_data->>'platform'='3000' and created_at is not null);
 create temporary table app_settings(key text,value jsonb,updated_by uuid) on commit drop;
 create trigger settings_test after insert or update on pg_temp.app_settings for each row execute function public.record_operation_history();
 insert into pg_temp.app_settings values(s,'{"password":"never-log-this"}',u);
 assert exists(select from public.audit_log where actor_id=u and after_data->>'section'=s and after_data::text not like '%never-log-this%');
 assert not has_table_privilege('authenticated','public.audit_log','update,delete');
 perform public.msg_lines(u,'{"action":"list"}');
end $$;
rollback;
