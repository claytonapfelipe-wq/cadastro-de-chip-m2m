-- Private server operations. No tokens in application tables or audit payloads.
create or replace function public.carblock_wa_config(actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 return jsonb_build_object('open',public.notification_open(),'credentials',
   (select coalesce(jsonb_object_agg(name,decrypted_secret),'{}'::jsonb)
    from vault.decrypted_secrets where name in
    ('CARBLOCK_ZERNIO_KEY','CARBLOCK_ZERNIO_PROFILE','CARBLOCK_WA_NUMBER','CARBLOCK_WA_TEST_NUMBER')));
end $$;
revoke all on function public.carblock_wa_config(uuid) from public,anon,authenticated;
grant execute on function public.carblock_wa_config(uuid) to service_role;

create or replace function public.carblock_wa_log(actor uuid, event_name text, destination text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 if event_name not in ('connect_start','test_start','test_accepted','test_refused','test_unknown','verified','verification_failed')
   or destination !~ '^[0-9]{4}$' then raise invalid_parameter_value; end if;
 if event_name='test_start' then
  perform pg_advisory_xact_lock(hashtext('carblock_wa_test'));
  if not public.notification_open() or exists(select from public.audit_log
   where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
  then return false; end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(actor,event_name,'whatsapp',actor,jsonb_build_object('final',destination));
 return true;
end $$;
revoke all on function public.carblock_wa_log(uuid,text,text) from public,anon,authenticated;
grant execute on function public.carblock_wa_log(uuid,text,text) to service_role;
