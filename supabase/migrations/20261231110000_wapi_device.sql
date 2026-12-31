create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb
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
 -- Device status is profile text. The pairing endpoint reports live connectivity.
 if code=200 and d ? 'connectedPhone' and not (d ? 'connected') then
  a:=cb_msg.wapi_request('instance/qr-code');
  if a->>'code' is distinct from '200' or a#>>'{data,connected}' is distinct from 'true' then
   return jsonb_build_object('state','offline','code',a->'code');
  end if;
  d:=d||'{"connected":true}'::jsonb;
 end if;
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
