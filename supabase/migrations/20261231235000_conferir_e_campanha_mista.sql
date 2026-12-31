-- O tipo real acompanha cada destinatário, mesmo com modelo de outro público.
do $$
declare f text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
begin
 if strpos(f,'where kind=m.kind and id')=0 or strpos(f,'select case when m.kind=')=0 then raise exception 'Confira msg_campaign';end if;
 f:=replace(f,'where kind=m.kind and id',$a$where (kind=m.kind or (p->>'mixed'='true' and kind in ('cliente','revendedor'))) and id$a$);
 f:=replace(f,'v:=c.vars||cb_msg.extra',$a$v:=c.vars||jsonb_build_object('cliente_nome',c.name,'revendedor_nome',c.name)||cb_msg.extra$a$);
 f:=replace(f,'jsonb_build_object(''id'',c.id,','jsonb_build_object(''kind'',c.kind,''id'',c.id,');
 f:=replace(f,'select case when m.kind=','select case when x.kind=');
 execute replace(f,'x(id uuid,name text','x(kind text,id uuid,name text');
 f:=pg_get_functiondef('cb_msg.finish(cb_msg.queue)'::regprocedure);
 if strpos(f,'where id=q.recipient and kind=m.kind')=0 then raise exception 'Confira finish';end if;
 execute replace(f,'where id=q.recipient and kind=m.kind',$a$where id=q.recipient and kind=case when q.campaign is null then m.kind when q.customer is null then 'revendedor' else 'cliente' end$a$);
end $$;

alter table cb_msg.monthly_checks
 add column confirmed_at timestamptz, add column confirmed_by uuid references public.profiles,
 add column reminder uuid unique, add column escalated_at timestamptz;
create index monthly_pending on cb_msg.monthly_checks(due) where notice is not null and confirmed_at is null;
update cb_msg.models set body=replace(body,'Se já conferiu, marque este aviso como lido no Chip M2M.','Depois de conferir, clique em Mensalidade conferida no sino ou em Tarefas.'),revision=revision+1
 where line_event like 'monthly_%' and body like '%Se já conferiu, marque este aviso como lido no Chip M2M.%';

create function public.monthly_review(target uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); j cb_msg.monthly_checks;
begin
 if u is null or not coalesce(public.is_active_user(u),false) then raise insufficient_privilege;end if;
 if target is not null then
 select * into strict j from cb_msg.monthly_checks where notice=target and staff=u for update;
 if j.confirmed_at is null then
 update cb_msg.monthly_checks set confirmed_by=u,confirmed_at=clock_timestamp() where id=j.id;
 update public.admin_notice_reads set read_at=coalesce(read_at,now()) where user_id=u and notice_id in(j.notice,j.reminder);
 update cb_msg.queue set state='cancelled',changed_by=u,detail='Mensalidade conferida' where id=j.message and state='pending';
 end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('notice',j1.notice,'reminder',j1.reminder,'staff',coalesce(p.full_name,p.username),
 'mine',j1.staff=u,'title',n.title,'body',n.body,'created',n.created_at,'confirmed',j1.confirmed_at)
 order by j1.confirmed_at desc nulls first,j1.due),'[]') from cb_msg.monthly_checks j1
 join public.admin_notices n on n.id=j1.notice join public.profiles p on p.id=j1.staff
 where (j1.staff=u or public.is_active_admin(u)) and (j1.confirmed_at is null or j1.confirmed_at>now()-interval '30 days'));
end $$;
revoke all on function public.monthly_review(uuid) from public,anon;
grant execute on function public.monthly_review(uuid) to authenticated;

create function cb_msg.monthly_followup() returns void language plpgsql security definer set search_path='' as $$
declare row1 record; dest uuid; nid uuid; title1 text; content text; escalate boolean; msg uuid;
begin
 if not public.notification_open() then return;end if;
 for row1 in select j.*,n.title,n.body,p.full_name,p.email from cb_msg.monthly_checks j
 join public.admin_notices n on n.id=j.notice join public.profiles p on p.id=j.staff and p.active
 join cb_msg.models m on m.id=j.model and m.active
 where j.confirmed_at is null and j.escalated_at is null and
 coalesce(n.notify_after,n.created_at)<=now()-case when j.reminder is null then interval '1 hour' else interval '24 hours' end
 and (j.chip is null or exists(select from public.chips c where c.id=j.chip and c.status='ativo' and coalesce(c.client_id,c.reseller_id)=j.owner_id))
 order by j.due limit 100 for update of j skip locked loop
 escalate:=row1.reminder is not null;
 for dest in select id from public.profiles where active and case when escalate then public.is_active_admin(id) else id=row1.staff end loop
 title1:=case when escalate then 'Mensalidade pendente na equipe' else 'Lembrete de conferência' end;
 content:=case when escalate then row1.full_name||' ainda não confirmou. Confira em Tarefas. '||row1.title else row1.body end;
 insert into public.admin_notices(title,body,scope,target_user,channels,created_by,href,private_notice,notify_after)
 values(title1,content,'um',dest,array['web','push'],dest,'/tarefas',true,now()) returning id into nid;
 insert into public.admin_notice_reads(notice_id,user_id) values(nid,dest);
 perform public.notify_ping('aviso_admin',dest,title1,'Confira em Tarefas.','/tarefas');
 if not escalate then
 msg:=null;
 if not exists(select from cb_msg.queue where id=row1.message and state in ('pending','sending','queued','unknown')) then
 insert into cb_msg.queue(client,phone,body,actor,author,due,model,recipient,email,subject)
 select row1.full_name,b.phone,content,b.actor,a.full_name,now(),row1.model,dest,btrim(row1.email),title1
 from cb_msg.bell b join public.profiles a on a.id=b.actor
 where b.staff=dest and 'mensalidade'=any(b.categories) and public.is_active_admin(b.actor)
 and btrim(row1.email) ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' returning id into msg;
 end if;
 update cb_msg.monthly_checks set reminder=nid,message=coalesce(msg,message) where id=row1.id;
 end if;
 end loop;
 if escalate then update cb_msg.monthly_checks set escalated_at=now() where id=row1.id;end if;
 end loop;
end $$;
revoke all on function cb_msg.monthly_followup() from public,anon,authenticated,service_role;
do $$
declare f text:=pg_get_functiondef('cb_msg.bell_items(uuid,text[])'::regprocedure);
begin
 execute replace(f,'mc.notice=(n->>''id'')::uuid','(n->>''id'')::uuid in (mc.notice,mc.reminder)');
 f:=pg_get_functiondef('cb_msg.finish(cb_msg.queue)'::regprocedure);
 execute replace(f,'where mc.message=q.id and b.staff','where mc.message=q.id and mc.confirmed_at is null and b.staff');
end $$;
select cron.schedule('carblock_revisao_mensal','*/5 * * * *','select cb_msg.monthly_followup()');
