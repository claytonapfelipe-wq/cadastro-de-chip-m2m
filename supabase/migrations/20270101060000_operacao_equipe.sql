create schema cb_team;
revoke all on schema cb_team from public,anon,authenticated;
create table cb_team.access(id uuid primary key,blocked text[] not null);
create table cb_team.approved(model uuid primary key,revision integer not null);
alter table cb_msg.queue add column staff_revision integer;
create function cb_team.allowed(u uuid,f text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.is_active_user(u) and (public.is_active_admin(u) or
 (exists(select from public.user_roles where user_id=u and role='colaborador') and
 f in ('catalog','lines','migration','quality','history','send','tasks') and
 not exists(select from cb_team.access a where a.id=u and f=any(a.blocked)))),false)
$$;
create function public.can_review_quality() returns boolean language sql stable security definer set search_path='' as $$
 select cb_team.allowed(auth.uid(),'quality')
$$;
revoke execute on function public.can_review_quality() from public,anon;
grant execute on function public.can_review_quality() to authenticated;
create function public.team_ops(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 op text:=p->>'op'; target uuid:=(p->>'target')::uuid; m cb_msg.models; c cb_msg.people;
 old_value jsonb; result jsonb; b text; s text; flags text[];
begin
 if not coalesce(public.is_active_user(uid),false) then raise insufficient_privilege;end if;
 if op in ('admin','permissions','approve') then
  if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
  if op='permissions' then
   if not exists(select from public.user_roles where user_id=target and role='colaborador') or public.is_active_admin(target) then raise insufficient_privilege;end if;
   select array(select jsonb_array_elements_text(p->'blocked')) into flags;
   select to_jsonb(a.blocked) into old_value from cb_team.access a where id=target for update;
   insert into cb_team.access values(target,flags) on conflict(id) do update set blocked=excluded.blocked;
   insert into public.audit_log(actor_id,target_user_id,action,before_data,after_data) values(uid,target,'equipe_permissoes',jsonb_build_object('bloqueados',old_value),jsonb_build_object('bloqueados',flags));
  elsif op='approve' then
   select * into strict m from cb_msg.models where id=target and active and kind in ('cliente','revendedor') and line_event is null and revision=(p->>'revision')::int for update;
   select to_jsonb(a) into old_value from cb_team.approved a where model=target;
   insert into cb_team.approved values(target,case when p->>'approved'='true' then m.revision else -1 end) on conflict(model) do update set revision=excluded.revision;
   insert into public.audit_log(actor_id,action,before_data,after_data) values(uid,'equipe_modelo',old_value,p);
  end if;
  return jsonb_build_object('users',(select jsonb_agg(jsonb_build_object('id',r.id,'name',r.full_name,'blocked',coalesce(a.blocked,'{}')) order by r.full_name)
  from public.profiles r left join cb_team.access a on a.id=r.id where public.is_active_user(r.id) and not public.is_active_admin(r.id) and exists(select from public.user_roles where user_id=r.id and role='colaborador')),
  'models',(select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'revision',t.revision,'approved',coalesce(a.revision=t.revision,false)) order by t.name) from cb_msg.models t left join cb_team.approved a on a.model=t.id where t.active and t.kind in ('cliente','revendedor') and t.line_event is null));
 elsif op='access' then
  return jsonb_build_object('quality',cb_team.allowed(uid,'quality'),'history',cb_team.allowed(uid,'history'),'send',cb_team.allowed(uid,'send'),
  'done',case when cb_team.allowed(uid,'tasks') then (select count(*) from public.daily_tasks where done_by=uid and status='concluida' and not personal and done_at>=now()-interval '30 days') end);
 elsif op='history' and cb_team.allowed(uid,'history') then
  return (select coalesce(jsonb_agg(h),'[]') from (select q.id,q.client,q.state,q.detail,q.created,q.wa,q.mail from cb_msg.queue q join cb_msg.models t on t.id=q.model where t.kind in ('cliente','revendedor') and q.cleaned_at is null order by q.created desc limit 100) h);
 end if;
 if not cb_team.allowed(uid,'send') then raise insufficient_privilege;end if;
 if op='models' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'revision',t.revision) order by t.name),'[]') from cb_msg.models t join cb_team.approved a on a.model=t.id and a.revision=t.revision where t.active and t.kind in ('cliente','revendedor') and t.line_event is null);
 end if;
 select t.* into strict m from cb_msg.models t join cb_team.approved a on a.model=t.id and a.revision=t.revision where t.active and t.kind in ('cliente','revendedor') and t.line_event is null and t.id=(p->>'model')::uuid and t.revision=(p->>'revision')::int for share;
 if op='search' and length(trim(p->>'q'))>=2 then
  return (select coalesce(jsonb_agg(h),'[]') from (select x.id,x.name,x.email,x.phone from cb_msg.people x where x.kind=m.kind and strpos(lower(x.name),lower(trim(p->>'q')))>0 order by x.name limit 20) h);
 end if;
 select * into strict c from cb_msg.people where id=(p->>'recipient')::uuid and kind=m.kind;
 if coalesce(c.phone,'') !~ '^55[1-9][0-9]{9,10}$' or coalesce(c.email,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' then raise invalid_parameter_value;end if;
 c.vars:=c.vars||cb_msg.extra(c,m.subject||chr(10)||m.body);
 b:=cb_msg.render(m.body,c.vars);s:=cb_msg.render(m.subject,c.vars);
 if strpos(b||s,'[faltando ')>0 or s ~ '[[:cntrl:]]' or length(b)>2000 then raise invalid_parameter_value;end if;
 result:=jsonb_build_object('phone',c.phone,'email',c.email,'body',b,'subject',s);
 if op='preview' then return result;end if;
 if op='send' and p @> result and p->>'consent'='true' then
  insert into cb_msg.queue(customer,client,phone,body,actor,author,due,model,recipient,email,subject,staff_revision)
  values(case when m.kind='cliente' then c.id end,c.name,c.phone,b,uid,(select full_name from public.profiles where id=uid),now(),m.id,c.id,c.email,s,m.revision);
  return 'true';
 end if;
 raise insufficient_privilege;
end $$;
revoke all on function public.team_ops(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.team_ops(uuid,jsonb) to service_role;

CREATE OR REPLACE FUNCTION cb_fleet.fleet(uid uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=uid; op text:=p->>'op'; cid uuid:=(p->>'customer')::uuid;
 lid uuid:=(p->>'id')::uuid; l cb_fleet.lines; s jsonb; admin boolean:=coalesce(public.is_active_admin(u),false);
begin
 if u is null or not coalesce(public.is_active_user(u),false) then raise insufficient_privilege;end if;
 if op='catalog' then return (select jsonb_agg(t order by model) from cb_fleet.catalog t);end if;
 if op='list' then
 return jsonb_build_object('admin',admin,'manage',cb_team.allowed(u,'lines'),'models',cb_team.allowed(u,'catalog'),'stages',cb_team.allowed(u,'migration'),'lines',(select coalesce(jsonb_agg(l1 order by plate),'[]') from cb_fleet.lines l1 where customer=cid and discarded is null));
 end if;
 if not admin and not cb_team.allowed(u,case when op='save' then 'lines' when op in ('progress','stage') then 'migration' else 'denied' end) then raise insufficient_privilege;end if;
 if op='targets' then
 return (select coalesce(jsonb_agg(distinct a),'[]') from (
 select customer id,'cliente' kind,tech from cb_fleet.inventory where customer is not null
 union all select reseller,'revendedor',tech from cb_fleet.inventory where reseller is not null) a);
 elsif op='model' then
 insert into cb_fleet.catalog(model,tech) values(trim(p->>'model'),p->>'tech')
 on conflict(key) do update set tech=excluded.tech returning to_jsonb(catalog.*) into s;
 elsif op='stage' then
 if coalesce(p->>'stage','') not in ('Pendente','Comunicado','Agendado','Recusado') then raise invalid_parameter_value;end if;
 select to_jsonb(i)||jsonb_build_object('stage',p->>'stage') into strict s from cb_fleet.inventory i
 where i.id=lid and customer=cid and tech='2G';
 elsif op='progress' then
 return (select coalesce(jsonb_object_agg(i.id,case when i.tech='4G' and e.snapshot is not null then 'Concluído'
 when i.tech='2G' and i.imei is not distinct from (e.snapshot->>'imei') then e.snapshot->>'stage' end),'{}')
 from cb_fleet.inventory i left join lateral (select snapshot from cb_fleet.events where target=i.id and events.op='stage' and snapshot->>'customer'=cid::text order by seq desc limit 1) e on true where i.customer=cid);
 elsif op='discard' then
 update cb_fleet.lines set discarded=now() where customer=cid and id=lid and discarded is null returning * into strict l;
 s:=to_jsonb(l);
 elsif op='save' then
 perform 1 from public.customers where id=cid and active for update;
 if not found then raise exception 'Cliente inativo';end if;
 l:=jsonb_populate_record(null::cb_fleet.lines,p-'discarded');
 if exists(select from public.chips where disposed_at is null and (iccid=l.iccid or imei=l.imei or msisdn=l.phone)) then
 raise exception 'Identificador já cadastrado em Chips M2M';end if;
 if lid is null then
 insert into cb_fleet.lines(customer,phone,iccid,plate,vehicle,imei,model,platform)
 values(cid,l.phone,l.iccid,l.plate,l.vehicle,l.imei,l.model,l.platform) returning * into l;
 else
 update cb_fleet.lines set phone=l.phone,iccid=l.iccid,plate=l.plate,vehicle=l.vehicle,imei=l.imei,model=l.model,platform=l.platform
 where customer=cid and id=lid and discarded is null returning * into strict l;
 end if;
 lid:=l.id;s:=to_jsonb(l);
 else raise invalid_parameter_value;end if;
 insert into cb_fleet.events(actor,op,target,snapshot) values(u,op,lid,s);
 return s;
end $function$;

CREATE OR REPLACE FUNCTION public.fleet(uid uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 previous cb_fleet.catalog;
 saved cb_fleet.catalog;
 base uuid:=(p->>'parent')::uuid;
 target_id uuid:=(p->>'ref')::uuid;
 label text:=trim(p->>'model');
 k text:=cb_fleet.key(label);
begin
 if p->>'op' not in ('model','createModel','editModel') then
   return cb_fleet.fleet(uid,p);
 end if;
 if uid is null or not cb_team.allowed(uid,'catalog') or (p->>'op'='model' and not coalesce(public.is_active_admin(uid),false)) or not coalesce(public.is_active_user(uid),false) then raise insufficient_privilege;end if;
 lock table cb_fleet.catalog in share row exclusive mode;
 if p->>'op'='model' then
   select ref,parent into target_id,base from cb_fleet.catalog where key=k;
 elsif p->>'op'='createModel' then
   target_id:=null;
 elsif target_id is null then raise invalid_parameter_value;
 end if;
 if exists(select from cb_fleet.catalog where ref is distinct from target_id and (key=k or k=any(aliases))) then
   raise unique_violation;
 end if;
 if base is not null and (base=target_id or not exists(select from cb_fleet.catalog where ref=base and parent is null)
   or exists(select from cb_fleet.catalog where parent=target_id)) then raise invalid_parameter_value;end if;
 if target_id is null then
   insert into cb_fleet.catalog(model,tech,parent) values(label,p->>'tech',base) returning * into saved;
 else
   select * into strict previous from cb_fleet.catalog where ref=target_id;
   if p->>'op'='editModel' and previous.revision is distinct from (p->>'revision')::int then raise serialization_failure;end if;
   update cb_fleet.catalog set model=label,tech=p->>'tech',parent=base,revision=revision+1,
    aliases=array_remove(aliases||array[key],k)
   where ref=target_id returning * into saved;
 end if;
 insert into cb_fleet.events(actor,op,target,snapshot) values(uid,p->>'op',saved.ref,jsonb_build_object('before',previous,'after',saved));
 return to_jsonb(saved);
end $function$;

CREATE OR REPLACE FUNCTION cb_msg.finish(q cb_msg.queue)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare m cb_msg.models; c cb_msg.people; res jsonb; w text; e text;
begin


 if exists(select from cb_msg.monthly_checks where message=q.id) and not exists(
 select from cb_msg.monthly_checks mc join cb_msg.bell b on b.staff=mc.staff
 where mc.message=q.id and mc.confirmed_at is null and b.staff=q.recipient and b.phone=q.phone and 'mensalidade'=any(b.categories)
 and public.is_active_admin(b.actor)
 and (mc.chip is null or exists(select from public.chips c1 where c1.id=mc.chip and c1.status='ativo' and coalesce(c1.client_id,c1.reseller_id)=mc.owner_id))
 ) then
 update cb_msg.queue set state='cancelled',detail='Inscrição ou vínculo alterado' where id=q.id;
 return;end if;
 if q.team_chip is not null and not exists(
 select from cb_msg.bell b join public.chips ch on ch.id=q.team_chip join cb_msg.models tm on tm.id=q.model
 where b.staff=q.recipient and b.phone=q.phone and 'linhas'=any(b.categories)
 and public.is_active_admin(b.actor) and tm.active and
 case when tm.line_event in ('cancel_sent','cancel_check') then ch.status='em_cancelamento' and ch.cancellation_sent_at=q.team_started
 when tm.line_event in ('resume_sent','resume_check') then ch.status='reativacao_solicitada' and ch.reactivation_requested_at=q.team_started
 else true end
 ) then
 update cb_msg.queue set state='cancelled',detail='Inscrição ou etapa da linha alterada' where id=q.id;
 return;end if;
 if q.bell_key is not null then
 if not exists(select from cb_msg.bell b join public.profiles p on p.id=b.staff
 where b.staff=q.recipient and b.phone=q.phone and btrim(p.email)=q.email and p.active
 and public.is_active_admin(q.actor) and public.is_active_admin(b.actor)
 and cb_msg.bell_items(b.staff,b.categories)->q.bell_key->>'body'=q.body for share of b) then
 update cb_msg.queue set state='cancelled',detail='Aviso resolvido ou inscrição alterada' where id=q.id;
 return;end if;
 else
 select * into m from cb_msg.models where id=q.model and active for share;
 select * into c from cb_msg.people where id=q.recipient and kind=case when q.campaign is null then m.kind when q.customer is null then 'revendedor' else 'cliente' end;
 if c.id is null or c.email is distinct from q.email or (m.kind<>'equipe' and c.phone is distinct from q.phone)
 or not coalesce(case when q.staff_revision is null then public.is_active_admin(q.actor)
 else q.campaign is null and q.auto_day is null and cb_team.allowed(q.actor,'send')
 and m.kind in ('cliente','revendedor') and m.line_event is null and m.revision=q.staff_revision
 and exists(select from cb_team.approved where model=m.id and revision=m.revision) end,false) or (q.auto_day is not null and
 (not exists(select from cb_msg.alerts where model=q.model and staff=q.recipient and phone=q.phone)
 or q.auto_day<>(now() at time zone 'America/Sao_Paulo')::date or (c.vars->>'cancelamentos'='0' and c.vars->>'reativacoes'='0'))) then
 update cb_msg.queue set state='cancelled',detail='Modelo, contato ou pendência mudou.' where id=q.id;return;end if;
 end if;
 if not cb_msg.ready(clock_timestamp()) and not cb_msg.outside_ok(q.campaign) then
 update cb_msg.queue set state='pending',attempted=null where id=q.id;return;end if;
 if q.auto_day is not null then q.body:=cb_msg.render(m.body,c.vars);q.subject:=cb_msg.render(m.subject,c.vars);end if;
 res:=cb_msg.wapi(case when cb_msg.outside_ok(q.campaign) then 'send' else 'scheduled' end,q.phone,q.body);
 w:=coalesce(res->>'state','unknown');
 if w='closed' then update cb_msg.queue set state='pending',attempted=null where id=q.id;return;end if;
 e:=case when cb_msg.outside_ok(q.campaign) then cb_msg.send_email(q,true) else cb_msg.email(q) end;
 update cb_msg.queue set state=case when w='accepted' and e='aceito' then 'sent' when w='unknown' or e='a conferir' then 'unknown' else 'failed' end,
 body=q.body,subject=q.subject,remote_id=res->>'ref',wa=w,mail=e,detail='WhatsApp · '||case w when 'accepted' then 'aceito' when 'unknown' then 'a conferir' when 'offline' then 'desconectado' when 'mismatch' then 'número divergente' else 'erro ('||w||')' end||' | E-mail · '||e where id=q.id;
end $function$;
