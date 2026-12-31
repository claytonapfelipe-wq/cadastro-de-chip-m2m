-- Assinaturas explícitas. A chave e o conteúdo identificam cada pendência ativa.
create table cb_msg.bell (
 staff uuid primary key references public.profiles,
 actor uuid not null references public.profiles,
 phone text not null check(phone ~ '^55[1-9][0-9]{9,10}$'),
 categories text[] not null check(categories <@ array['estoque','conferencia','ativacao','reativacao','tarefa','aviso']),
 seen jsonb not null default '{}', revision int not null default 1
);
alter table cb_msg.queue add column bell_key text;

-- Mesmas consultas do sino, com destinatário explícito nas versões privadas do cron.
do $feed$
declare f record; def text;
begin
 for f in select oid,proname from pg_proc where pronamespace='public'::regnamespace and proname in ('alerts_feed','my_admin_notices','my_tasks') loop
 def:=replace(pg_get_functiondef(f.oid),'FUNCTION public.'||f.proname||'(','FUNCTION cb_msg.'||f.proname||'(bell_user uuid'||case when f.proname='my_tasks' then ', ' else '' end);
 execute replace(def,'auth.uid()','bell_user');
 end loop;
end $feed$;
revoke all on function cb_msg.alerts_feed(uuid),cb_msg.my_admin_notices(uuid),cb_msg.my_tasks(uuid,jsonb) from public,anon,authenticated,service_role;
create function cb_msg.bell_items(staff_id uuid,types text[]) returns jsonb
language plpgsql set search_path='' as $$
declare alerts jsonb; tasks jsonb; notices jsonb; items jsonb;
begin
 if not coalesce(public.is_active_user(staff_id),false) or cardinality(types)=0 then return '{}';end if;
 alerts:=cb_msg.alerts_feed(staff_id)->'alerts';
 tasks:=cb_msg.my_tasks(staff_id,'{"situacao":"abertas"}'::jsonb)->'rows';
 notices:=cb_msg.my_admin_notices(staff_id);
 with events as (
 select a->>'kind' kind,'chip/'||(a->>'key') k,a->>'title' title,a->>'detail' detail,a#>>'{context,chip_id}' chip
 from jsonb_array_elements(alerts) a
 union all
 select case t->>'kind' when 'conferir_cancelamento' then 'conferencia' when 'conferir_reativacao' then 'reativacao' else 'tarefa' end,
 'tarefa/'||(t->>'id'),t->>'title',t->>'detail',t->>'chip_id'
 from jsonb_array_elements(tasks) t where coalesce(t->>'personal','false')<>'true'
 and (t->>'assigned_to' is null or t->>'assigned_to'=staff_id::text)
 and (t->>'claimed_by' is null or t->>'claimed_by'=staff_id::text)
 and not exists (select from jsonb_array_elements(alerts) a where a#>>'{context,chip_id}'=t->>'chip_id' and a->>'kind'=case t->>'kind' when 'conferir_cancelamento' then 'conferencia' when 'conferir_reativacao' then 'reativacao' end)
 union all
 select 'aviso','aviso/'||(n->>'id'),n->>'title',n->>'body',null from jsonb_array_elements(notices) n
 ), formatted as (
 select k,kind,regexp_replace(left(title,150),'[[:cntrl:]{}]',' ','g') subject,
 translate(left(concat_ws(chr(10),'🔔 CarBlock · '||title,nullif(detail,'')),1910),'{}','()')||chr(10)||'Confira no sino do Chip M2M.' body from events where kind=any(types) and k is not null
 )
 select coalesce(jsonb_object_agg(k,jsonb_build_object('kind',kind,'subject',subject,'body',body)),'{}') into items from formatted;
 return items;
end $$;

create function public.msg_bell(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid:=(p->>'staff')::uuid; cats text[]; events jsonb; prev cb_msg.bell; dest text:=p->>'phone';
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if p->>'op'='save' then
 select * into prev from cb_msg.bell where staff=sid for update;
 if coalesce(prev.revision,0) is distinct from (p->>'revision')::int then raise invalid_parameter_value;end if;
 cats:=array(select jsonb_array_elements_text(p->'categories'));
 if cardinality(cats)>0 and (p->>'consent' is distinct from 'true' or not exists(select from public.profiles where id=sid and active and btrim(email) ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$')) then raise invalid_parameter_value;end if;
 events:=cb_msg.bell_items(sid,cats);
 -- Não repete eventos já encaminhados ao editar a inscrição.
 select coalesce(jsonb_object_agg(key,value),'{}') into events from jsonb_each(events)
 where prev.seen->key=value or (coalesce(p->>'include','false')<>'true' and not coalesce((value->>'kind')=any(prev.categories),false));
 insert into cb_msg.bell(staff,actor,phone,categories,seen) values(sid,uid,dest,cats,events)
 on conflict(staff) do update set actor=uid,phone=excluded.phone,categories=excluded.categories,seen=excluded.seen,revision=cb_msg.bell.revision+1;
 update cb_msg.queue set state='cancelled',changed_by=uid,detail='Inscrição de alertas alterada'
 where recipient=sid and bell_key is not null and state='pending' and (phone<>dest or not (events ? bell_key));
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'alertas_sino','whatsapp',sid,p);
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('staff',staff,'phone',phone,'categories',categories,'revision',revision)),'[]') from cb_msg.bell);
end $$;
revoke all on function public.msg_bell(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_bell(uuid,jsonb) to service_role;

create function cb_msg.bell_sync() returns void language plpgsql security definer set search_path='' as $$
declare sub record; events jsonb; k text; item jsonb;
begin
 for sub in select b.*,p.full_name,p.email,a.full_name author from cb_msg.bell b join public.profiles p on b.staff=p.id join public.profiles a on a.id=b.actor
 where cardinality(b.categories)>0 and p.active and public.is_active_admin(b.actor) for update of b skip locked loop
 events:=cb_msg.bell_items(sub.staff,sub.categories);
 if events=sub.seen then continue;end if;
 update cb_msg.queue set state='cancelled',detail='Aviso atualizado ou resolvido' where recipient=sub.staff and bell_key is not null and state='pending' and (events->bell_key is distinct from sub.seen->bell_key);
 for k,item in select key,value from jsonb_each(events) where sub.seen->key is distinct from value loop
 insert into cb_msg.queue(client,phone,body,actor,author,due,recipient,email,subject,bell_key)
 values(sub.full_name,sub.phone,item->>'body',sub.actor,sub.author,clock_timestamp(),sub.staff,btrim(sub.email),item->>'subject',k);
 end loop;
 update cb_msg.bell set seen=events where staff=sub.staff;
 end loop;
end $$;
revoke all on function cb_msg.bell_sync(),cb_msg.bell_items(uuid,text[]) from public,anon,authenticated,service_role;
create or replace function cb_msg.finish(q cb_msg.queue) returns void language plpgsql as $$
declare m cb_msg.models; c cb_msg.people; res jsonb; w text; e text;
begin
 if q.bell_key is not null then
 if not exists(select from cb_msg.bell b join public.profiles p on p.id=b.staff
 where b.staff=q.recipient and b.phone=q.phone and btrim(p.email)=q.email and p.active
 and public.is_active_admin(q.actor) and public.is_active_admin(b.actor)
 and cb_msg.bell_items(b.staff,b.categories)->q.bell_key->>'body'=q.body for share of b) then
 update cb_msg.queue set state='cancelled',detail='Aviso resolvido ou inscrição alterada' where id=q.id;
 return;end if;
 else
 select * into m from cb_msg.models where id=q.model and active for share;
 select * into c from cb_msg.people where id=q.recipient and kind=m.kind;
 if c.id is null or c.email is distinct from q.email or (m.kind<>'equipe' and c.phone is distinct from q.phone)
 or not coalesce(public.is_active_admin(q.actor),false) or (q.auto_day is not null and
 (not exists(select from cb_msg.alerts where model=q.model and staff=q.recipient and phone=q.phone)
 or q.auto_day<>(now() at time zone 'America/Sao_Paulo')::date or (c.vars->>'cancelamentos'='0' and c.vars->>'reativacoes'='0'))) then
 update cb_msg.queue set state='cancelled',detail='Modelo, contato ou pendência mudou.' where id=q.id;return;end if;
 end if;
 if not cb_msg.ready(clock_timestamp()) then
 update cb_msg.queue set state='pending',attempted=null where id=q.id;return;end if;
 if q.auto_day is not null then q.body:=cb_msg.render(m.body,c.vars);q.subject:=cb_msg.render(m.subject,c.vars);end if;
 res:=cb_msg.wapi('scheduled',q.phone,q.body);
 w:=coalesce(res->>'state','unknown');
 if w='closed' then update cb_msg.queue set state='pending',attempted=null where id=q.id;return;end if;
 e:=cb_msg.email(q);
 update cb_msg.queue set state=case when w='accepted' and e='aceito' then 'sent' when w='unknown' or e='a conferir' then 'unknown' else 'failed' end,
 body=q.body,subject=q.subject,remote_id=res->>'ref',wa=w,mail=e,detail='WhatsApp · '||case w when 'accepted' then 'aceito' when 'unknown' then 'a conferir' when 'offline' then 'desconectado' when 'mismatch' then 'número divergente' else 'erro ('||w||')' end||' | E-mail · '||e where id=q.id;
end $$;
create or replace procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira os canais.' where state='sending' and attempted<now()-interval '10 minutes';
 if not cb_msg.ready(clock_timestamp()) then return; end if;
 select * into cfg from cb_msg.settings for update;
 if cfg.last_sample>clock_timestamp()-make_interval(mins=>cfg.gap) or exists(select from cb_msg.queue where attempted>clock_timestamp()-make_interval(mins=>cfg.gap) or state='sending') then return; end if;
 perform cb_msg.daily();
 select * into q from cb_msg.queue where state='pending' and (bell_key is not null or exists(select from cb_msg.models m where m.id=model and m.active)) and due<=clock_timestamp() order by due,created,id limit 1 for update skip locked;
 if not found then return; end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;

select cron.schedule('carblock_sino_minuto','* * * * *','select cb_msg.bell_sync()');
