-- A data pedida é o limite inferior, não uma garantia de disparo.
create function cb_msg.campaign_window(requested timestamptz) returns jsonb language plpgsql stable set search_path='' as $$
declare cfg cb_msg.settings; earliest timestamptz; candidate timestamptz; day1 date; reason text;
begin
 select * into strict cfg from cb_msg.settings;
 if not cfg.enabled then return jsonb_build_object('reason','Fila pausada');end if;
 earliest:=greatest(requested,now(),cfg.last_sample+make_interval(mins=>cfg.gap),
 (select max(attempted) from cb_msg.queue)+make_interval(mins=>cfg.gap));
 reason:=case when requested>now() then 'Início programado'
 when not cb_msg.ready(now()) then 'Aguardando horário permitido'
 when earliest>now() then 'Aguardando intervalo entre envios'
 else 'Na fila de envio' end;
 if earliest<=now() or earliest<>date_trunc('minute',earliest) then earliest:=date_trunc('minute',earliest)+interval '1 minute';end if;
 day1:=(earliest at time zone 'America/Sao_Paulo')::date;
 for i in 0..30 loop
 candidate:=greatest(earliest,(day1+i+greatest(cfg.start_at,time '09:00')) at time zone 'America/Sao_Paulo');
 if cb_msg.ready(candidate) then
 return jsonb_build_object('reason',reason,'opening',candidate);
 end if;
 end loop;
 return jsonb_build_object('reason','Confira os dias e horários da fila');
end $$;
revoke all on function cb_msg.campaign_window(timestamptz) from public,anon,authenticated,service_role;
do $$
declare f text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
begin
 if strpos(f,'a.created,f.full_name author,count(*) total')=0 then raise exception 'Confira msg_campaign';end if;
 execute replace(f,'a.created,f.full_name author,count(*) total',
 'a.created,f.full_name author,case when bool_or(q.state=''pending'') then cb_msg.campaign_window(a.due) end as timing,count(*) total');
end $$;

alter table cb_msg.campaigns add column outside_by uuid references public.profiles;
create function cb_msg.outside_ok(cid uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from cb_msg.campaigns a cross join cb_msg.settings s
 where s.enabled and a.id=cid and a.outside_by is not null and public.is_active_admin(a.outside_by))
$$;
revoke all on function cb_msg.outside_ok(uuid) from public,anon,authenticated,service_role;

do $$
declare f text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
begin
 f:=replace(f,'if op=''list'' then',$control$
 if op='outside' then
   cid:=(p->>'id')::uuid;
   if p->>'consent' is distinct from 'true' or jsonb_typeof(p->'enabled') is distinct from 'boolean' then raise invalid_parameter_value;end if;
   update cb_msg.campaigns set outside_by=case when (p->>'enabled')::boolean then uid end
   where id=cid and exists(select from cb_msg.queue where campaign=cid and state='pending');
   if not found then raise invalid_parameter_value;end if;
   insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'campanha_horario','whatsapp',cid,p);
   return jsonb_build_object('count',1);
 end if;
 if op='list' then$control$);
 execute replace(f,'a.created,f.full_name author,case when bool_or(q.state=''pending'')',
 'a.created,f.full_name author,a.outside_by is not null as outside,case when bool_or(q.state=''pending'') and cb_msg.outside_ok(a.id) then jsonb_build_object(''reason'',''Horário excepcional autorizado. A fila respeita o início solicitado e o intervalo.'') when bool_or(q.state=''pending'')');
 f:=pg_get_functiondef('cb_msg.finish(cb_msg.queue)'::regprocedure);
 if strpos(f,'if not cb_msg.ready(clock_timestamp()) then')=0 or strpos(f,'e:=cb_msg.email(q);')=0 then raise exception 'Confira finish';end if;
 f:=replace(f,'if not cb_msg.ready(clock_timestamp()) then','if not cb_msg.ready(clock_timestamp()) and not cb_msg.outside_ok(q.campaign) then');
 f:=replace(f,'cb_msg.wapi(''scheduled'',q.phone,q.body)','cb_msg.wapi(case when cb_msg.outside_ok(q.campaign) then ''send'' else ''scheduled'' end,q.phone,q.body)');
 execute replace(f,'e:=cb_msg.email(q);','e:=case when cb_msg.outside_ok(q.campaign) then cb_msg.send_email(q,true) else cb_msg.email(q) end;');
end $$;

create or replace procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings; regular boolean;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira os canais.' where state='sending' and attempted<now()-interval '10 minutes';
 select * into strict cfg from cb_msg.settings for update;
 if not cfg.enabled then return;end if;
 regular:=cb_msg.ready(clock_timestamp());
 if cfg.last_sample>clock_timestamp()-make_interval(mins=>cfg.gap) or exists(select from cb_msg.queue where attempted>clock_timestamp()-make_interval(mins=>cfg.gap) or state='sending') then return; end if;
 if regular then perform cb_msg.daily();end if;
 select * into q from cb_msg.queue where state='pending' and (regular or cb_msg.outside_ok(campaign))
 and (bell_key is not null or exists(select from cb_msg.models m where m.id=model and m.active)) and due<=clock_timestamp()
 order by due,created,id limit 1 for update skip locked;
 if not found then return; end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;
