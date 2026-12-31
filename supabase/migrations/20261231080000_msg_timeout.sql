create or replace function cb_msg.finish(q cb_msg.queue) returns void language plpgsql as $$
declare token text; sender text; r extensions.http_response; d jsonb; outcome text:='failed'; reason text:='Confira a Wappfly e o número financeiro.'; posted boolean:=false;
begin
 select btrim(decrypted_secret) into token from vault.decrypted_secrets where name='CARBLOCK_WAPPFLY_TOKEN';
 select btrim(decrypted_secret) into sender from vault.decrypted_secrets where name='CARBLOCK_WA_NUMBER';
 if not cb_msg.allowed(clock_timestamp()) or token is null or coalesce((select decrypted_secret from vault.decrypted_secrets where name='CARBLOCK_WA_PROVIDER'),'wappfly')<>'wappfly' then
 reason:='Confira horário, provedor e token.';
 else
 perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','8000');
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','15000');
 select * into r from extensions.http(('GET','https://wappfly.com/api/me',array[extensions.http_header('X-API-Token',token)],null,null)::extensions.http_request);
 if r.status=200 then d:=r.content::jsonb; else reason:='Falha na consulta à Wappfly (HTTP '||r.status||').'; end if;
 if d#>>'{session,status}'='connected' and (d#>>'{session,phone_jid}') ~ ('^'||sender||'(:[0-9]+)?@s[.]whatsapp[.]net$') and sender~'^[0-9]{10,15}$' then
 if coalesce((d#>>'{user,requests_left}')::int,0)<1 then reason:='Cota indisponível.';
 elsif not exists(select from public.customers c where id=q.customer and active and stopped_at is null and cb_msg.phone(c)=q.phone) or not coalesce(public.is_active_admin(q.actor),false) then reason:='Confira cadastro, número e responsável.';
 elsif cb_msg.allowed(clock_timestamp()) then
 posted:=true;
 select * into r from extensions.http(('POST','https://wappfly.com/api/messages/send',array[extensions.http_header('X-API-Token',token)],'application/json',jsonb_build_object('to',q.phone||'@s.whatsapp.net','text',q.body,'wait',5)::text)::extensions.http_request);
 d:=r.content::jsonb;
 if r.status=200 and d->>'sent'='true' and d->>'status'='sent' and length(d->>'wa_msg_id')>0 then outcome:='sent'; reason:='Aceita pelo WhatsApp. Entrega não confirmada.';
 elsif r.status=202 and d->>'queued'='true' then outcome:='queued'; reason:='Na fila da Wappfly. Confira antes de repetir.';
 elsif r.status between 400 and 499 or (r.status=502 and d->>'status'='failed') then reason:='Recusada pela Wappfly (HTTP '||r.status||').';
 else outcome:='unknown'; reason:='Resposta incerta. Confira o celular.'; end if;
 else reason:='Janela encerrada durante a verificação.'; end if;
 end if;
 end if;
 update cb_msg.queue set state=outcome,detail=reason,remote_id=case when posted then d->>'msg_id' end where id=q.id;
exception when others then
 update cb_msg.queue set state=case when posted then 'unknown' else 'failed' end,detail=case when posted then 'Envio incerto. Confira antes de repetir.' else 'Erro na verificação da sessão.' end where id=q.id;
end $$;

-- Record provider queue separately from acceptance. Look up only the exact outgoing ID.
create function public.wa_test_result(actor uuid, outcome text default null, reference text default null)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 if outcome is not null then
  if outcome not in ('test_queued','test_accepted','test_refused','test_unknown') or length(reference)>200 then raise invalid_parameter_value; end if;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
  values(actor,outcome,'whatsapp',gen_random_uuid(),jsonb_build_object('msg_id',reference,'provider','wappfly','final',(select right(btrim(decrypted_secret),4) from vault.decrypted_secrets where name='CARBLOCK_WA_TEST_NUMBER')));
 end if;
 select action into result from public.audit_log where entity_type='whatsapp' and action in ('test_queued','test_accepted','test_refused','test_unknown','test_failed','test_delivered')
 order by created_at desc limit 1;
 return result;
end $$;
revoke all on function public.wa_test_result(uuid,text,text) from public,anon,authenticated;
grant execute on function public.wa_test_result(uuid,text,text) to service_role;

create function cb_msg.review() returns void language plpgsql as $$
declare token text; dest text; ref text; qid uuid; aid uuid; r extensions.http_response; st text; result text; detail_text text;
begin
 select entity_id,after_data->>'msg_id' into aid,ref from public.audit_log t
 where entity_type='whatsapp' and action='test_queued' and created_at>now()-interval '30 min'
 and after_data->>'msg_id' is not null
 and not exists(select from public.audit_log a where a.entity_type='whatsapp' and a.entity_id=t.entity_id and a.action in ('test_failed','test_delivered','test_accepted'))
 order by created_at desc limit 1;
 if aid is not null then
 select btrim(decrypted_secret) into dest from vault.decrypted_secrets where name='CARBLOCK_WA_TEST_NUMBER';
 else
 select id,phone,remote_id into qid,dest,ref from cb_msg.queue where state='queued' and remote_id is not null and attempted>now()-interval '30 min' order by random() limit 1;
 end if;
 if nullif(ref,'') is null or dest is null or dest !~ '^[0-9]{10,15}$' then return; end if;
 select btrim(decrypted_secret) into token from vault.decrypted_secrets where name='CARBLOCK_WAPPFLY_TOKEN';
 if token is null then return; end if;
 perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','8000');
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','15000');
 select * into r from extensions.http(('GET','https://wappfly.com/api/history?jid='||dest||'%40s.whatsapp.net&limit=100',array[extensions.http_header('X-API-Token',token)],null,null)::extensions.http_request);
 if r.status<>200 then return; end if;
 select m->>'status' into st from jsonb_array_elements(r.content::jsonb) m where m->>'msg_id'=ref and m->>'from_me' in ('true','1') limit 1;
 if st='failed' then result:='test_failed'; detail_text:='A Wappfly informou falha após o enfileiramento.';
 elsif st in ('delivery_ack','read') then result:='test_delivered'; detail_text:='Entrega confirmada pela Wappfly.';
 elsif st in ('sent','server_ack') then result:='test_accepted'; detail_text:='Enviada. Entrega ainda não confirmada.';
 else return; end if;
 if aid is not null then
 insert into public.audit_log(action,entity_type,entity_id,after_data) values(result,'whatsapp',aid,jsonb_build_object('msg_id',ref,'status',st));
 else
 update cb_msg.queue set state=case when st='failed' then 'failed' else 'sent' end,detail=detail_text where id=qid and state='queued';
 end if;
end $$;
revoke all on function cb_msg.review() from public,anon,authenticated,service_role;
select cron.schedule('carblock_msg_resultado','* * * * *','select cb_msg.review()');
