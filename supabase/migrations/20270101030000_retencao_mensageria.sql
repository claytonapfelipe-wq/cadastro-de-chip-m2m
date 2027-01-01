create table cb_msg.storage_runs(
 day date primary key, ran timestamptz not null default now(), cleaned integer not null,
 bytes bigint not null, counts jsonb not null
);
create table cb_msg.capacity(singleton boolean primary key default true check(singleton),mb integer check(mb>0));
insert into cb_msg.capacity default values;
alter table cb_msg.models add column retention text check(retention in ('festa','financeiro','relatorio','preservar'));
alter table cb_msg.queue add column cleaned_at timestamptz, add column retention text,
 alter column phone drop not null,
 add constraint contact_until_cleanup check(phone is not null or (cleaned_at is not null and state in ('sent','failed')));
create function cb_msg.classify(q cb_msg.queue) returns text language plpgsql stable set search_path='' as $$
declare m cb_msg.models;
begin
 select * into m from cb_msg.models where id=q.model;
 if q.team_chip is not null or m.line_event ~* 'cancel|reativ|reactiv'
 or concat_ws(' ',m.name,q.subject,q.body) ~* 'cancelamento|reativa(ção|cao)' then return 'documento';end if;
 if m.retention is not null then return m.retention;end if;
 if q.bell_key is not null or m.kind='equipe' then return 'alerta';end if;
 if m.kind='fatura' or concat_ws(' ',m.name,q.subject) ~* 'fatura|pagamento|cobran[çc]a|serasa|inadimpl|mensalidade|reajuste|financeiro' then return 'financeiro';end if;
 if m.kind='revendedor' and m.name ~* 'relat[óo]rio|fechamento' then return 'relatorio';end if;
 if q.campaign is not null and m.name ~* 'ano novo|natal|p[áa]scoa|comemorativ|dia das m[ãa]es|dia dos pais|anivers[áa]rio' then return 'festa';end if;
 return 'outro';
end $$;
create function cb_msg.stamp_retention() returns trigger language plpgsql set search_path='' as $$
begin new.retention:=cb_msg.classify(new);return new;end $$;
create trigger retention before insert on cb_msg.queue for each row execute function cb_msg.stamp_retention();
-- Preserve original event audit on maintenance writes.
alter table cb_msg.queue disable trigger track;
update cb_msg.queue q set retention=cb_msg.classify(q);
alter table cb_msg.queue enable trigger track;
drop trigger track on cb_msg.queue;
create trigger track after insert or update on cb_msg.queue for each row when(new.cleaned_at is null) execute function cb_msg.track();

create view cb_msg.expired as
select q.id,q.retention,octet_length(q.body)+coalesce(octet_length(q.subject),0)+coalesce(octet_length(q.email),0)+octet_length(q.phone) bytes
from cb_msg.queue q where q.cleaned_at is null and q.state in ('sent','failed')
and q.retention not in ('documento','preservar') and q.team_chip is null
and not exists(select from cb_msg.line_events where message=q.id)
and not exists(select from cb_msg.monthly_checks where (message=q.id or reminder=q.id) and confirmed_at is null)
and q.attempted <= now()-make_interval(days=>case when q.state='failed' then 60
 when q.retention='festa' then 10 when q.retention='alerta' then 60 when q.retention='relatorio' then 180
 when q.retention='financeiro' then 365 end);

create function cb_msg.open_counts() returns jsonb language sql stable set search_path='' as $$
 with items as (
 select chip,operation from cb_msg.line_requests where not closed
 union select id,case status::text when 'em_cancelamento' then 'cancelamento' else 'reativação' end from public.chips
 where status::text in ('em_cancelamento','reativacao_solicitada') and disposed_at is null)
 select jsonb_build_object('pending',(select count(*) from cb_msg.queue where state in ('pending','sending','queued','unknown')),
 'cancel',count(*) filter(where operation='cancelamento'),'resume',count(*) filter(where operation='reativação')) from items
$$;
create function cb_msg.clean_daily() returns void language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date; stats jsonb; n integer; size_bytes bigint;
begin
 if not pg_try_advisory_xact_lock(702410069) or exists(select from cb_msg.storage_runs where day=today) then return;end if;
 stats:=cb_msg.open_counts();
 with cleared as (
 update cb_msg.queue q set body='Conteúdo removido por prazo de retenção',subject=null,email=null,phone=null,
 client='Histórico resumido',remote_id=null,cleaned_at=now()
 from cb_msg.expired e where q.id=e.id and q.cleaned_at is null and q.state in ('sent','failed')
 returning e.bytes)
 select count(*),coalesce(sum(bytes),0) into n,size_bytes from cleared;
 insert into cb_msg.storage_runs(day,cleaned,bytes,counts) values(today,n,size_bytes,stats);
 if stats <> '{"pending":0,"cancel":0,"resume":0}'::jsonb then
 insert into public.admin_notices(title,body,scope,target_user,channels,created_by,private_notice,cancela_em)
 select 'Pendências diárias · Mensageria',
 format('Mensagens em aberto ou agendadas — %s. Cancelamentos — %s. Reativações — %s. Confira Mensageria → Histórico e as operações de linhas.',stats->>'pending',stats->>'cancel',stats->>'resume'),
 'um',id,array['web'],id,true,now()+interval '24 hours' from public.profiles where active and public.is_active_admin(id);
 end if;
end $$;
create function public.msg_storage(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if uid is null or not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if p ? 'mb' then update cb_msg.capacity set mb=(p->>'mb')::int;end if;
 if p ? 'model' then
 update cb_msg.models set retention=p->>'policy' where id=(p->>'model')::uuid and line_event is null and kind in ('cliente','revendedor');
 if not found then raise invalid_parameter_value;end if;
 end if;
 if p ? 'model' or p ? 'mb' then
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'retencao_mensageria','whatsapp',uid,p);
 end if;
 return jsonb_build_object('mb',(select mb from cb_msg.capacity),'db',pg_database_size(current_database()),
 'used',(select sum(pg_total_relation_size(oid)) from pg_class where relnamespace='cb_msg'::regnamespace and relkind='r'),
 'eligible',(select count(*) from cb_msg.expired),'counts',cb_msg.open_counts(),
 'runs',(select coalesce(jsonb_agg(r),'[]') from (select * from cb_msg.storage_runs order by day desc limit 30) r),
 'models',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'policy',retention) order by name),'[]')
 from cb_msg.models where line_event is null and kind in ('cliente','revendedor')));
end $$;
revoke all on function public.msg_storage(uuid,jsonb),cb_msg.clean_daily(),cb_msg.open_counts(),cb_msg.classify(cb_msg.queue),cb_msg.stamp_retention() from public,anon,authenticated,service_role;
grant execute on function public.msg_storage(uuid,jsonb) to service_role;
select cron.schedule('carblock_limpeza_mensageria','0 11 * * *','select cb_msg.clean_daily()');
