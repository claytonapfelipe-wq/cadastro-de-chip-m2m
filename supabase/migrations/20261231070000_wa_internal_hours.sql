-- Permission is bound to the full test number separately provisioned in Vault.
create function cb_msg.personal_test(suffix text default null) returns boolean
language sql stable security definer set search_path='' as $$
 with cfg as (select jsonb_object_agg(name,btrim(decrypted_secret)) c from vault.decrypted_secrets
 where name in ('CARBLOCK_WA_TEST_24H','CARBLOCK_WA_TEST_NUMBER','CARBLOCK_WA_PROVIDER','CARBLOCK_WAPPFLY_TOKEN','CARBLOCK_WA_NUMBER'))
 select coalesce((c->>'CARBLOCK_WA_TEST_NUMBER')=(c->>'CARBLOCK_WA_TEST_24H')
 and (suffix is null or suffix=right(c->>'CARBLOCK_WA_TEST_NUMBER',4))
 and (c->>'CARBLOCK_WA_TEST_NUMBER')<>(c->>'CARBLOCK_WA_NUMBER')
 and length(c->>'CARBLOCK_WAPPFLY_TOKEN')>0
 and coalesce(nullif(c->>'CARBLOCK_WA_PROVIDER',''),'wappfly')='wappfly',false) from cfg
$$;
revoke all on function cb_msg.personal_test(text) from public,anon,authenticated,service_role;
-- Private server operations. No tokens in application tables or audit payloads.
create or replace function public.carblock_wa_config(actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 return jsonb_build_object('open',public.notification_open() or cb_msg.personal_test(),'personal',cb_msg.personal_test(),'credentials',
   (select coalesce(jsonb_object_agg(name,decrypted_secret),'{}'::jsonb)
    from vault.decrypted_secrets where name in
    ('CARBLOCK_WAPPFLY_TOKEN','CARBLOCK_WA_PROVIDER','CARBLOCK_EVO_URL','CARBLOCK_EVO_INSTANCE','CARBLOCK_EVO_KEY','CARBLOCK_ZERNIO_KEY','CARBLOCK_ZERNIO_PROFILE','CARBLOCK_WA_NUMBER','CARBLOCK_WA_TEST_NUMBER')));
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
  if not (public.notification_open() or cb_msg.personal_test(destination)) or exists(select from public.audit_log
   where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
  then return false; end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(actor,event_name,'whatsapp',actor,jsonb_build_object('final',destination));
 return true;
end $$;
revoke all on function public.carblock_wa_log(uuid,text,text) from public,anon,authenticated;
grant execute on function public.carblock_wa_log(uuid,text,text) to service_role;
