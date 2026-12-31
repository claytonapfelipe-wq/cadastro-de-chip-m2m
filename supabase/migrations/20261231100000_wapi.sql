-- Select W-API for the new client. Never retry an unknown POST on another provider.
update cb_msg.settings set enabled=false where singleton;
create function cb_msg.wa_provider() returns text language sql stable as $$
 select coalesce((select nullif(btrim(decrypted_secret),'') from vault.decrypted_secrets where name='CARBLOCK_WA_PROVIDER'),'wapi')
$$;
create or replace function cb_msg.personal_test(suffix text default null) returns boolean
language sql stable security definer set search_path='' as $$
 with cfg as (select jsonb_object_agg(name,btrim(decrypted_secret)) c from vault.decrypted_secrets
 where name in ('CARBLOCK_WA_TEST_24H','CARBLOCK_WA_TEST_NUMBER','CARBLOCK_WAPPFLY_TOKEN','CARBLOCK_WAPI_TOKEN','CARBLOCK_WA_NUMBER'))
 select coalesce((c->>'CARBLOCK_WA_TEST_NUMBER')=(c->>'CARBLOCK_WA_TEST_24H')
 and (suffix is null or suffix=right(c->>'CARBLOCK_WA_TEST_NUMBER',4))
 and (c->>'CARBLOCK_WA_TEST_NUMBER')<>(c->>'CARBLOCK_WA_NUMBER')
 and case cb_msg.wa_provider() when 'wapi' then length(c->>'CARBLOCK_WAPI_TOKEN')>0 when 'wappfly' then length(c->>'CARBLOCK_WAPPFLY_TOKEN')>0 else false end,false) from cfg
$$;
create function public.wa_config_v2(actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg jsonb; flags jsonb;
begin
 cfg:=public.carblock_wa_config(actor);
 if cb_msg.wa_provider()<>'wapi' then return cfg; end if;
 select jsonb_object_agg(name,case when name in ('CARBLOCK_WAPI_INSTANCE','CARBLOCK_WAPI_TOKEN')
 then case when length(btrim(decrypted_secret))>0 then 'configured' else '' end else btrim(decrypted_secret) end)
 into flags from vault.decrypted_secrets where name in ('CARBLOCK_WAPI_INSTANCE','CARBLOCK_WAPI_TOKEN','CARBLOCK_WA_TEST_NUMBER','CARBLOCK_WA_NUMBER');
 return cfg||jsonb_build_object('credentials',coalesce(flags,'{}'::jsonb)||jsonb_build_object('CARBLOCK_WA_PROVIDER','wapi'));
end $$;

create function cb_msg.wapi_request(path text, payload jsonb default null) returns jsonb
language plpgsql set search_path='' as $$
declare token text; inst text; r extensions.http_response; d jsonb;
begin
 select btrim(decrypted_secret) into token from vault.decrypted_secrets where name='CARBLOCK_WAPI_TOKEN';
 select btrim(decrypted_secret) into inst from vault.decrypted_secrets where name='CARBLOCK_WAPI_INSTANCE';
 if cb_msg.wa_provider()<>'wapi' or nullif(token,'') is null or token ~ '[[:space:]]' or inst is null or inst !~ '^[a-zA-Z0-9_-]{1,160}$' or path not in ('instance/device','instance/status','instance/qr-code','message/send-text') then return '{"code":0}'; end if;
 perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','8000');
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','15000');
 select * into r from extensions.http((case when payload is null then 'GET' else 'POST' end::extensions.http_method,
 'https://api.w-api.app/v1/'||path||'?instanceId='||inst,
 array[extensions.http_header('Authorization','Bearer '||token)],'application/json',payload::text)::extensions.http_request);
 if r.status between 200 and 299 then d:=r.content::jsonb; end if;
 if coalesce(d->>'instanceId',inst)<>inst then return '{"code":409}'; end if;
 return jsonb_build_object('code',r.status,'data',d);
exception when others then return '{"code":-1}';
end $$;

create function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb
language plpgsql set search_path='' as $$
declare a jsonb; d jsonb; code int; sender text; actual text; qr text; ref text; posted boolean:=false;
begin
 select btrim(decrypted_secret) into sender from vault.decrypted_secrets where name='CARBLOCK_WA_NUMBER';
 if op='connect' then
  a:=cb_msg.wapi_request('instance/qr-code');
  d:=a->'data';
  qr:=coalesce(d->>'qrcode',d->>'qrCode',d->>'base64Image',d->>'qr',d->>'value');
  if qr like 'iVBORw0KGgo%' then qr:='data:image/png;base64,'||qr;end if;
  if length(qr)<200000 and qr ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$' and coalesce(d->>'connected','false')<>'true' then return jsonb_build_object('state','qr','qr',qr);end if;
  if coalesce(d->>'connected','false')<>'true' then return jsonb_build_object('state','qr_missing','code',a->'code');end if;
 end if;
 a:=cb_msg.wapi_request('instance/device');
 if a->>'code'='404' then a:=cb_msg.wapi_request('instance/status');end if;
 d:=a->'data';code:=(a->>'code')::int;
 actual:=coalesce(d->>'phone',d->>'phoneNumber',d->>'connectedPhone',d#>>'{device,phone}',d#>>'{device,id}',d#>>'{data,phone}',d#>>'{data,phoneNumber}',d->>'wid',d->>'number');
 actual:=regexp_replace(split_part(split_part(actual,'@',1),':',1),'[+ ()-]','','g');
 if code<>200 or coalesce(d->>'error','false')<>'false' or coalesce(d->>'connected',d#>>'{data,connected}',d->>'status','') not in ('true','connected','open') then
 return jsonb_build_object('state','offline','code',code); end if;
 if sender is null or sender!~'^[0-9]{10,15}$' or actual is distinct from sender then return '{"state":"mismatch"}';end if;
 if op='scheduled' and not cb_msg.allowed(clock_timestamp()) then return '{"state":"closed"}';end if;
 if op not in ('send','scheduled') then return jsonb_build_object('state','verified','number','+'||sender);end if;
 if dest is null or dest=sender or dest!~'^[1-9][0-9]{9,14}$' or nullif(btrim(body),'') is null then return '{"state":"invalid"}';end if;
 posted:=true;
 a:=cb_msg.wapi_request('message/send-text',jsonb_build_object('phone',dest,'message',body,'delayMessage',0));
 code:=(a->>'code')::int; d:=a->'data';
 ref:=coalesce(d->>'messageId',d#>>'{key,id}',d#>>'{data,messageId}',d->>'message_id');
 if code between 400 and 499 or d->>'error'='true' or d->>'success'='false' then return jsonb_build_object('state','refused','code',code);end if;
 if code between 200 and 299 and coalesce(d->>'error','false')='false' and (code=202 or length(ref)>0 or d->>'success'='true') then
 return jsonb_build_object('state','accepted','ref',left(ref,180));end if;
 return '{"state":"unknown"}';
exception when others then return jsonb_build_object('state',case when posted then 'unknown' else 'offline' end);
end $$;
create function public.wa_wapi(actor uuid,op text,expected text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare dest text; res jsonb; sender text;
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege;end if;
 if cb_msg.wa_provider()<>'wapi' or op not in ('connect','verify','test') then raise invalid_parameter_value;end if;
 select btrim(decrypted_secret) into sender from vault.decrypted_secrets where name='CARBLOCK_WA_NUMBER';
 if op='test' then
 select btrim(decrypted_secret) into dest from vault.decrypted_secrets where name='CARBLOCK_WA_TEST_NUMBER';
 if expected is null or expected is distinct from right(dest,4) or not public.carblock_wa_log(actor,'test_start',expected) then return '{"state":"blocked"}';end if;
 res:=cb_msg.wapi('send',dest,'Teste interno do WhatsApp financeiro da CarBlock.');
 perform public.carblock_wa_log(actor,case res->>'state' when 'accepted' then 'test_accepted' when 'unknown' then 'test_unknown' else 'test_refused' end,expected);
 else
 res:=cb_msg.wapi(op);
 perform public.carblock_wa_log(actor,case res->>'state' when 'qr' then 'connect_start' when 'verified' then 'verified' else 'verification_failed' end,right(sender,4));
 end if;
 return res-'ref';
end $$;
revoke all on function public.wa_wapi(uuid,text,text), public.wa_config_v2(uuid) from public,anon,authenticated;
grant execute on function public.wa_wapi(uuid,text,text), public.wa_config_v2(uuid) to service_role;

alter function cb_msg.finish(cb_msg.queue) rename to finish_fly;
create function cb_msg.finish(q cb_msg.queue) returns void language plpgsql set search_path='' as $$
declare res jsonb;
begin
 if cb_msg.wa_provider()='wappfly' then perform cb_msg.finish_fly(q);return; end if;
 if cb_msg.wa_provider()<>'wapi' or not cb_msg.allowed(clock_timestamp()) or not coalesce(public.is_active_admin(q.actor),false)
 or not exists(select from public.customers c where c.id=q.customer and active and stopped_at is null and cb_msg.phone(c)=q.phone)
 then update cb_msg.queue set state='failed',detail='Confira provedor, horário, responsável e cadastro.' where id=q.id;return;end if;
 res:=cb_msg.wapi('scheduled',q.phone,q.body);
 update cb_msg.queue set state=case res->>'state' when 'unknown' then 'unknown' when 'accepted' then 'sent' else 'failed' end,
 detail=case res->>'state' when 'accepted' then 'W-API aceitou o pedido. Entrega não confirmada.' when 'unknown' then 'Resultado incerto. Confira a W-API antes de repetir.' when 'closed' then 'Janela de envio encerrada.' when 'mismatch' then 'Número financeiro divergente.' else 'Confira a conexão W-API e o destinatário.' end,remote_id=res->>'ref' where id=q.id;
end $$;
revoke all on all routines in schema cb_msg from public,anon,authenticated,service_role;
