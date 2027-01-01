create index if not exists audit_actor_time on public.audit_log(actor_id,created_at desc,id desc);

-- Resolve old identities only through records bearing the same UUID.
create function public.audit_directory() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.is_active_user(auth.uid()),false) then raise insufficient_privilege;end if;
 return (
 with names as (
 select id,full_name||' (@'||username||')' label,active,0 priority,created_at stamp from public.profiles
 union all select actor_id,actor_label,null,1,created_at from public.audit_log where actor_id is not null
 union all select actor_id,actor_name,null,2,created_at from public.customer_history where actor_id is not null and actor_name is not null
 union all select actor_id,actor_name,null,2,created_at from public.chip_history where actor_id is not null and actor_name is not null
 union all select target_user_id,coalesce(after_data->>'full_name',before_data->>'full_name',after_data->>'username',before_data->>'username'),null,3,created_at
 from public.audit_log where target_user_id is not null and action like 'usuario_%'
 ), chosen as (
 select distinct on(id) id,coalesce(nullif(trim(label),''),'ID '||id::text) as name,active
 from names order by id,(nullif(trim(label),'') is null),priority,stamp desc,label
 )
 select coalesce(jsonb_agg(c order by active desc nulls last,name,id),'[]') from chosen c);
end $$;
revoke all on function public.audit_directory() from public,anon;
grant execute on function public.audit_directory() to authenticated;

-- Preserve the fleet actor supplied by the server after session verification.
create function cb_fleet.publish_history() returns trigger language plpgsql security definer set search_path='' as $$
declare b jsonb; a jsonb:=new.snapshot; entity text:='linha_propria';
begin
 if new.op in ('createModel','editModel','model') then
   entity:='modelo_rastreador'; b:=a->'before'; a:=coalesce(a->'after',a);
 elsif new.op='stage' then
   entity:='migracao_rastreador';
   select snapshot into b from cb_fleet.events where target=new.target and seq<new.seq and op='stage'
    and snapshot->>'customer'=a->>'customer' order by seq desc limit 1;
 else
   select snapshot into b from cb_fleet.events where target=new.target and seq<new.seq and op='save' order by seq desc limit 1;
 end if;
 insert into public.audit_log(actor_id,entity_type,entity_id,action,before_data,after_data,created_at)
 values(new.actor,entity,new.target,case when new.op='discard' then 'linha_propria_descartada'
 when new.op='stage' then 'migracao_atualizada' when b is null or b='null'::jsonb then 'registro_inserido' else 'registro_alterado' end,b,a,new.stamp);
 return new;
end $$;
create trigger fleet_history after insert on cb_fleet.events for each row execute function cb_fleet.publish_history();

-- Settings, invites and reminder preferences retain field names, never credentials.
create function public.record_operation_history() returns trigger language plpgsql security definer set search_path='' as $$
declare
 b jsonb:=case when tg_op<>'INSERT' then to_jsonb(old) end;
 a jsonb:=case when tg_op<>'DELETE' then to_jsonb(new) end;
 r jsonb:=coalesce(a,b); who uuid:=auth.uid(); ref uuid; fields text[]; section text;
begin
 if a is not distinct from b then return null;end if;
 if tg_table_name='app_settings' then
   section:=r->>'key';
   if jsonb_typeof(r->'value')='object' then
     select array_agg(k order by k) into fields from jsonb_object_keys(coalesce(b->'value','{}')||coalesce(a->'value','{}')) k
     where a->'value'->k is distinct from b->'value'->k;
   end if;
   if who is null and (tg_op='INSERT' or a->>'updated_by' is distinct from b->>'updated_by') then who:=(a->>'updated_by')::uuid;end if;
   b:=null;a:=jsonb_build_object('section',section,'fields',fields);
 elsif tg_table_name='invites' then
   b:=b-array['token','note'];a:=a-array['token','note'];
   if tg_op='INSERT' then who:=coalesce(who,(a->>'created_by')::uuid);end if;
 elsif tg_table_name='signup_requests' then
   ref:=(r->>'user_id')::uuid;
   who:=coalesce(who,case when tg_op='INSERT' then ref else (a->>'reviewed_by')::uuid end);
   b:=b-array['cpf','email','review_note'];a:=a-array['cpf','email','review_note'];
 elsif tg_table_name='chip_price_changes' then
   ref:=(r->>'chip_id')::uuid;who:=coalesce(who,(r->>'actor_id')::uuid);
   b:=jsonb_build_object('price_cents',r->'de_cents');
   a:=jsonb_build_object('price_cents',r->'para_cents','field',r->'campo','reason',r->'motivo');
 elsif tg_table_name='conference_history' then
   ref:=(r->>'chip_id')::uuid;who:=coalesce(who,(r->>'actor_id')::uuid);
   b:=jsonb_build_object('status',r->'previous_status');
   a:=jsonb_build_object('status',r->'new_status','result',r->'result','deadline',r->'deadline');
 elsif tg_table_name in ('reminder_preferences','team_reminder_settings') then
   ref:=(r->>'owner_id')::uuid;
   a:=a-'next_at';b:=b-'next_at';
 elsif tg_table_name='daily_tasks' then
   if (r->>'personal')::boolean or (b->>'personal')::boolean then return null;end if;
   ref:=(r->>'id')::uuid;
   a:=a-array['updated_at','detail','result'];b:=b-array['updated_at','detail','result'];
 elsif tg_table_name='disposal_reasons' or tg_table_name='national_holidays' then
   ref:=null;
 else
   ref:=case when tg_table_name='reseller_fee_events' then (r->>'chip_id')::uuid else (r->>'id')::uuid end;
   if tg_table_name='reactivation_tracking' then a:=a-'last_reminded';b:=b-'last_reminded';end if;
   if tg_table_name='cancellation_batches' then a:=a-array['email_to','email_error'];b:=b-array['email_to','email_error'];end if;
   if tg_table_name='chip_imports' then
     if tg_op='UPDATE' and a->'status'=b->'status' then return null;end if;
     a:=a-array['error_message','file_hash','column_mapping'];b:=b-array['error_message','file_hash','column_mapping'];
   end if;
 end if;
 if a is not distinct from b then return null;end if;
 insert into public.audit_log(actor_id,entity_type,entity_id,action,before_data,after_data)
 values(who,tg_table_name,ref,case when tg_table_name='chip_price_changes' then 'preco_alterado'
 when tg_table_name='conference_history' then 'conferencia_registrada'
 when tg_op='INSERT' then 'registro_inserido' when tg_op='DELETE' then 'registro_removido' else 'registro_alterado' end,b,a);
 return null;
end $$;
revoke all on function public.record_operation_history(),cb_fleet.publish_history() from public,anon,authenticated;
do $$
declare t text;
begin
 foreach t in array array['app_settings','invites','signup_requests','chip_price_changes','conference_history','national_holidays',
 'disposal_reasons','cancellation_batches','cancellation_attempts','reactivation_tracking','stock_requests','reseller_fee_events','chip_imports',
 'reminder_preferences','team_reminder_settings'] loop
 execute format('create trigger operation_history after insert or update or delete on public.%I for each row execute function public.record_operation_history()',t);
 end loop;
end $$;
create trigger task_edit_history after update on public.daily_tasks for each row
 when (new.status is not distinct from old.status and new.claimed_by is not distinct from old.claimed_by)
 execute function public.record_operation_history();

-- The caller of a retry or close can differ from the original requester.
alter function public.msg_lines(uuid,jsonb) set schema cb_msg;
revoke all on function cb_msg.msg_lines(uuid,jsonb) from public,anon,authenticated,service_role;
create function public.msg_lines(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; req cb_msg.line_requests; prior jsonb;
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if p->>'action' in ('retry','close') then
   select jsonb_build_object('stage',stage,'attempts',attempts,'closed',closed) into prior
   from cb_msg.line_requests where id=(p->>'id')::uuid;
 end if;
 result:=cb_msg.msg_lines(uid,p);
 if p->>'action' in ('register','retry','close') then
   select * into strict req from cb_msg.line_requests where
     case when p->>'action'='register' then chip=(p->>'id')::uuid and operation=p->>'operation' and not closed
          else id=(p->>'id')::uuid end;
   insert into public.audit_log(actor_id,entity_type,entity_id,action,before_data,after_data)
   values(uid,'pedido_linha',req.chip,'pedido_'||(p->>'action'),prior,
     jsonb_build_object('request',req.id,'operation',req.operation,'stage',req.stage,'attempts',req.attempts,
     'closed',req.closed,'fee_cents',req.fee,'msisdn',req.vars->>'linha','iccid',req.vars->>'iccid'));
 end if;
 return result;
end $$;
revoke all on function public.msg_lines(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_lines(uuid,jsonb) to service_role;
