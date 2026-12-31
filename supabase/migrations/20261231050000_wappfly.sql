-- Private server operations. No tokens in application tables or audit payloads.
create or replace function public.carblock_wa_config(actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 return jsonb_build_object('open',public.notification_open(),'credentials',
   (select coalesce(jsonb_object_agg(name,decrypted_secret),'{}'::jsonb)
    from vault.decrypted_secrets where name in
    ('CARBLOCK_WAPPFLY_TOKEN','CARBLOCK_WA_PROVIDER','CARBLOCK_EVO_URL','CARBLOCK_EVO_INSTANCE','CARBLOCK_EVO_KEY','CARBLOCK_ZERNIO_KEY','CARBLOCK_ZERNIO_PROFILE','CARBLOCK_WA_NUMBER','CARBLOCK_WA_TEST_NUMBER')));
end $$;
revoke all on function public.carblock_wa_config(uuid) from public,anon,authenticated;
grant execute on function public.carblock_wa_config(uuid) to service_role;
