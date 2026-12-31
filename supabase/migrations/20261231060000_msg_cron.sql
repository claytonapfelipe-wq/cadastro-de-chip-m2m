create schema cb_msg;
revoke all on schema cb_msg from public,anon,authenticated,service_role;
create extension http with schema extensions;
do $$declare f regprocedure; begin
 for f in select objid::regprocedure from pg_depend where classid='pg_proc'::regclass and refclassid='pg_extension'::regclass and refobjid=(select oid from pg_extension where extname='http') and deptype='e'
 loop execute format('revoke execute on function %s from public,anon,authenticated,service_role',f); end loop;
end $$;

create table cb_msg.settings(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 start_at time not null default '09:00', end_at time not null default '18:00',
 gap int not null default 5 check(gap between 3 and 120),
 check(start_at >= '09:00' and end_at <= '18:00' and end_at-start_at >= interval '15 minutes'));
insert into cb_msg.settings default values;

create table cb_msg.queue(
 id uuid primary key default gen_random_uuid(), customer uuid not null references public.customers,
 client text not null, phone text not null check(phone ~ '^55[0-9]{10,11}$'),
 body text not null check(length(btrim(body)) between 1 and 2000 and body !~ '[{}]'),
 actor uuid not null references public.profiles, author text not null,
 due timestamptz not null, created timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','sending','sent','queued','failed','unknown','cancelled')),
 attempted timestamptz, detail text, remote_id text, changed_by uuid
);
create index msg_due on cb_msg.queue(state,due);
create unique index msg_unique on cb_msg.queue(phone,md5(body),due) where state <> 'cancelled';
create function cb_msg.phone(c public.customers) returns text language sql immutable as $$
 select case when length(n) in (10,11) then '55'||n else n end from
 (select regexp_replace(coalesce(nullif(c.whatsapp,''),c.phone),'[^0-9]','','g') n) t
$$;
create function cb_msg.allowed(t timestamptz) returns boolean language sql stable as $$
 select enabled and public.notification_open(t) and
 (t at time zone 'America/Sao_Paulo')::time >= start_at and
 (t at time zone 'America/Sao_Paulo')::time < end_at from cb_msg.settings
$$;
create function cb_msg.track() returns trigger language plpgsql as $$
begin
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(case when new.state='pending' then new.actor when new.state='cancelled' then new.changed_by end,
 'whatsapp_'||new.state,'whatsapp',new.id,jsonb_build_object('cliente',new.client,'agendado_por',new.author,'data',new.due,'resultado',new.detail));
 return new;
end $$;
create trigger track after insert or update on cb_msg.queue for each row execute function cb_msg.track();

create function public.msg_admin(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op text:=p->>'op'; cfg cb_msg.settings; t timestamptz; a text; page int:=greatest(coalesce((p->>'page')::int,0),0);
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege; end if;
 if op='settings' then
 update cb_msg.settings set enabled=(p->>'enabled')::boolean,start_at=(p->>'start')::time,end_at=(p->>'end')::time,gap=(p->>'gap')::int where singleton returning * into cfg;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'whatsapp_cron','whatsapp',uid,to_jsonb(cfg));
 elsif op='add' then
 t:=(p->>'date')::timestamp at time zone 'America/Sao_Paulo';
 if t<=clock_timestamp() or (p->>'consent') is distinct from 'true' then raise exception 'Confira horário e autorização'; end if;
 select full_name into a from public.profiles where id=uid;
 insert into cb_msg.queue(customer,client,phone,body,actor,author,due)
 select id,name,cb_msg.phone(c),btrim(p->>'body'),uid,a,t from public.customers c
 where id=(p->>'customer')::uuid and active and stopped_at is null and cb_msg.phone(c)=p->>'phone';
 if not found then raise exception 'Cadastro divergente';end if;
 elsif op='cancel' then
 update cb_msg.queue set state='cancelled',changed_by=uid where id=(p->>'id')::uuid and state='pending';
 if not found then raise exception 'Já processada'; end if;
 end if;
 return jsonb_build_object('settings',(select to_jsonb(s) from cb_msg.settings s),
 'last',(select max(start_time) from cron.job_run_details where jobid=(select jobid from cron.job where jobname='carblock_msg_minuto')),
 'counts',(select jsonb_object_agg(state,n) from (select state,count(*) n from cb_msg.queue group by state) t),
 'clients',(select jsonb_agg(x) from (select id,name,cb_msg.phone(c) phone from public.customers c where active and stopped_at is null and cb_msg.phone(c)~'^55[0-9]{10,11}$' order by name) x),
 'rows',(select jsonb_agg(x) from (select id,client,phone,author,due,body,state,detail,attempted from cb_msg.queue
 where coalesce(p->>'filter','') in ('',state) order by created desc,id limit 25 offset page*25) x));
end $$;
revoke all on function public.msg_admin(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_admin(uuid,jsonb) to service_role;

create function cb_msg.finish(q cb_msg.queue) returns void language plpgsql as $$
declare token text; sender text; r extensions.http_response; d jsonb; outcome text:='failed'; reason text:='Confira a Wappfly e o número financeiro.'; posted boolean:=false;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='CARBLOCK_WAPPFLY_TOKEN';
 select decrypted_secret into sender from vault.decrypted_secrets where name='CARBLOCK_WA_NUMBER';
 if not cb_msg.allowed(clock_timestamp()) or token is null or coalesce((select decrypted_secret from vault.decrypted_secrets where name='CARBLOCK_WA_PROVIDER'),'wappfly')<>'wappfly' then
 reason:='Confira horário, provedor e token.';
 else
 perform set_config('http.curlopt_timeout_ms','10000',true);
 select * into r from extensions.http(('GET','https://wappfly.com/api/me',array[extensions.http_header('X-API-Token',token)],null,null)::extensions.http_request);
 if r.status=200 then d:=r.content::jsonb; end if;
 if d#>>'{session,status}'='connected' and (d#>>'{session,phone_jid}') ~ ('^'||sender||'(:[0-9]+)?@s[.]whatsapp[.]net$') and sender~'^[0-9]{10,15}$' then
 if coalesce((d#>>'{user,requests_left}')::int,0)<1 then reason:='Cota indisponível.';
 elsif not exists(select from public.customers c where id=q.customer and active and stopped_at is null and cb_msg.phone(c)=q.phone) or not coalesce(public.is_active_admin(q.actor),false) then reason:='Confira cadastro, número e responsável.';
 elsif cb_msg.allowed(clock_timestamp()) then
 posted:=true;
 select * into r from extensions.http(('POST','https://wappfly.com/api/messages/send',array[extensions.http_header('X-API-Token',token)],'application/json',jsonb_build_object('to',q.phone||'@s.whatsapp.net','text',q.body)::text)::extensions.http_request);
 d:=r.content::jsonb;
 if r.status=200 and d->>'sent'='true' and d->>'status'='sent' and length(d->>'wa_msg_id')>0 then outcome:='sent'; reason:='Aceita pelo WhatsApp. Entrega não confirmada.';
 elsif r.status=202 and d->>'queued'='true' then outcome:='queued'; reason:='Na fila da Wappfly. Confira antes de repetir.';
 elsif r.status between 400 and 499 or (r.status=502 and d->>'status'='failed') then reason:='Recusada pela Wappfly (HTTP '||r.status||').';
 else outcome:='unknown'; reason:='Resposta incerta. Confira o celular.'; end if;
 else reason:='Janela encerrada durante a verificação.'; end if;
 end if;
 end if;
 update cb_msg.queue set state=outcome,detail=reason,remote_id=d->>'wa_msg_id' where id=q.id;
exception when others then
 update cb_msg.queue set state=case when posted then 'unknown' else 'failed' end,detail=case when posted then 'Envio incerto. Confira antes de repetir.' else 'Erro na verificação da sessão.' end where id=q.id;
end $$;

-- Commit before outbound HTTP. A worker failure must never replay a POST.
create procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira o celular.' where state='sending' and attempted<now()-interval '10 minutes';
 if not cb_msg.allowed(clock_timestamp()) then return; end if;
 select * into cfg from cb_msg.settings for update;
 if exists(select from cb_msg.queue where attempted>clock_timestamp()-make_interval(mins=>cfg.gap) or state='sending') then return; end if;
 select * into q from cb_msg.queue where state='pending' and due<=clock_timestamp() order by due,created limit 1 for update skip locked;
 if not found then return; end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;
revoke all on all routines in schema cb_msg from public,anon,authenticated,service_role;
select cron.schedule('carblock_msg_minuto','* * * * *','call cb_msg.tick()');
