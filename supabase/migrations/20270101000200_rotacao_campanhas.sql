-- Cada campanha tem seu próprio ciclo. O cron continua reservando um destinatário por vez.
create function cb_msg.rotation(attempts bigint) returns integer language sql immutable strict as $$
 select case when attempts<=0 then 0 else (array[2,4,3,1])[1+((attempts-1)%4)::int] end
$$;
create function cb_msg.next_slot(cid uuid) returns timestamptz language sql stable set search_path='' as $$
 with last_send as (
 select attempted,campaign from cb_msg.queue where attempted is not null order by attempted desc limit 1
 )
 select greatest(s.last_sample+make_interval(mins=>s.gap),
 case when cid is not null and l.campaign=cid then
 date_trunc('minute',l.attempted)+make_interval(mins=>cb_msg.rotation(
   (select count(*) from cb_msg.queue where campaign=cid and attempted is not null)))
 else l.attempted+make_interval(mins=>s.gap) end)
 from cb_msg.settings s left join last_send l on true
$$;
revoke all on function cb_msg.rotation(bigint),cb_msg.next_slot(uuid) from public,anon,authenticated,service_role;
create function cb_msg.campaign_window(requested timestamptz,cid uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare cfg cb_msg.settings; earliest timestamptz; candidate timestamptz; day1 date; reason text;
begin
 select * into strict cfg from cb_msg.settings;
 if not cfg.enabled then return jsonb_build_object('reason','Fila pausada');end if;
 earliest:=greatest(requested,now(),cb_msg.next_slot(cid));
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

revoke all on function cb_msg.campaign_window(timestamptz,uuid) from public,anon,authenticated,service_role;
do $$
declare f text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
begin
 if strpos(f,'cb_msg.campaign_window(a.due)')=0 then raise exception 'Confira msg_campaign';end if;
 execute replace(f,'cb_msg.campaign_window(a.due)','cb_msg.campaign_window(a.due,a.id)');
end $$;
create or replace procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings; regular boolean;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira os canais.' where state='sending' and attempted<now()-interval '10 minutes';
 select * into strict cfg from cb_msg.settings for update;
 if not cfg.enabled then return;end if;
 regular:=cb_msg.ready(clock_timestamp());
 if exists(select from cb_msg.queue where state='sending') then return; end if;
 if regular then perform cb_msg.daily();end if;
 select * into q from cb_msg.queue where state='pending' and (regular or cb_msg.outside_ok(campaign))
 and (bell_key is not null or exists(select from cb_msg.models m where m.id=model and m.active)) and due<=clock_timestamp()
 order by due,created,id limit 1 for update skip locked;
 if not found then return; end if;
 if cb_msg.next_slot(q.campaign)>clock_timestamp() then return;end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;
