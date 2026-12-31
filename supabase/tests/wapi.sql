-- Offline fixture. Always roll back the request stub.
begin;
create or replace function cb_msg.wapi_request(path text,payload jsonb default null) returns jsonb language plpgsql as $$
declare sender text;
begin
 select btrim(decrypted_secret) into sender from vault.decrypted_secrets where name='CARBLOCK_WA_NUMBER';
 if path='instance/qr-code' and current_setting('wapi.paired',true)='yes' then return '{"code":200,"data":{"connected":true}}';end if;
 if path='instance/qr-code' then return '{"code":200,"data":{"qrcode":"data:image/png;base64,iVBORw0KGgoAAA=="}}';end if;
 if path='message/send-text' then
  assert payload->>'phone'='5511999999999' and payload->>'message'='fixture';
  return '{"code":200,"data":{"messageId":"example","error":false}}';
 end if;
 return jsonb_build_object('code',200,'data',jsonb_build_object('status','Profile text','connectedPhone',coalesce(current_setting('wapi.fake',true),sender)));
end $$;
do $$declare a uuid;begin
 select id into a from public.profiles where public.is_active_admin(id) limit 1;
 assert not has_function_privilege('authenticated','public.wa_wapi(uuid,text,text)','execute');
 assert public.wa_config_v2(a)#>>'{credentials,CARBLOCK_WA_PROVIDER}'='wapi';
 assert public.wa_wapi(a,'connect')->>'state'='qr';
 assert cb_msg.wapi('verify')->>'state'='offline';
 perform set_config('wapi.paired','yes',true);
 assert public.wa_wapi(a,'verify')->>'state'='verified';
 assert cb_msg.wapi('send','5511999999999','fixture')->>'state'='accepted';
 assert public.wa_wapi(a,'test','0000')->>'state'='blocked';
 perform set_config('wapi.fake','5511999999998',true);
 assert cb_msg.wapi('send','5511999999999','fixture')->>'state'='mismatch';
end $$;
select 'ok';
rollback;
