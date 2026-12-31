alter table cb_msg.settings add column days int[] not null default '{1,2,3,4,5}' check(cardinality(days)>0 and days <@ array[1,2,3,4,5]);
update cb_msg.settings set enabled=false;
create table cb_msg.models(
 id uuid primary key default gen_random_uuid(), name text unique not null, kind text not null check(kind in ('cliente','revendedor','equipe','fatura')),
 subject text not null,body text not null,active boolean not null default false,revision int not null default 1
);
insert into cb_msg.models(name,kind,subject,body,active) values
('Reajuste mensal • 2027','cliente','Reajuste da mensalidade em janeiro de 2027','⚠️ *AVISO DE REAJUSTE — CARBLOCK*

Olá, *{{cliente_nome}}*! 😊

A partir de *janeiro de 2027*, as mensalidades do plano mensal inferiores a *R$ 35,00 por veículo* serão reajustadas para *R$ 35,00 mensais por veículo*.

📡 O reajuste ocorre devido ao aumento dos custos de chips M2M, servidores e manutenção da plataforma.

Se tiver dúvidas sobre seu plano, responda a esta mensagem.

💙 Agradecemos pela compreensão e confiança!
*CarBlock Rastreadores*',true),
('Relatório do revendedor','revendedor','Resumo de veículos e chips','Olá, {{revendedor_nome}}!

📊 *Posição em {{data_atual}}*
Movimentação de {{competencia}} — {{veiculos_entrada}} entradas e {{veiculos_saida}} saídas
Veículos com placa distinta em linhas ativas — {{veiculos_ativos}}
Total de chips — {{chips_total}}
Chips ativos — {{chips_ativos}}
Em cancelamento — {{cancelamentos}}
Reativação solicitada — {{reativacoes}}

*CarBlock Rastreadores*',true),
('Pendências de chips','equipe','Chips para revisar','Olá, {{colaborador_nome}}! Confira as pendências no Chip M2M.

Em cancelamento — {{cancelamentos}}
Reativação solicitada — {{reativacoes}}',false),
('Boas-vindas','cliente','Boas-vindas à CarBlock','Olá, {{cliente_nome}}! Agradecemos por escolher a CarBlock Rastreadores.',false),
('Cadastro confirmado','cliente','Cadastro confirmado','Olá, {{cliente_nome}}! Seu cadastro na CarBlock foi realizado com sucesso.',false),
('Pagamento recebido','fatura','Pagamento recebido','Olá, {{cliente_nome}}! Confirmamos o pagamento de {{fatura_valor}}.',false),
('Fatura e reajuste','fatura','Fatura disponível e comunicado importante — CarBlock','🚨 *FATURA DISPONÍVEL + COMUNICADO IMPORTANTE — CARBLOCK*

Olá, *{{cliente_nome}}*! 😊

⚠️ *AVISO DE REAJUSTE*
A partir de *janeiro de 2027*, mensalidades inferiores a *R$ 35,00 por veículo* serão reajustadas para o valor mínimo de *R$ 35,00 mensais*.

📡 O reajuste ocorre devido ao aumento dos custos de chips M2M, servidores e manutenção da plataforma.

💳 *SUA FATURA JÁ ESTÁ DISPONÍVEL!*

💰 *Valor:* {{fatura_valor}}
📅 *Vencimento:* {{fatura_vencimento}}

🔗 *Pague sua fatura aqui:*
{{link_pagamento}}

💙 Agradecemos pela compreensão e confiança!

*CarBlock Rastreadores*
🤖 Mensagem automática.',false);
alter table cb_msg.queue alter column customer drop not null,
 add column model uuid references cb_msg.models, add column recipient uuid,
 add column email text,add column subject text,add column wa text,add column mail text,
 add column auto_day date;
create unique index daily_msg on cb_msg.queue(model,recipient,auto_day);
create table cb_msg.alerts(model uuid references cb_msg.models,staff uuid references public.profiles, phone text not null check(phone~'^55[0-9]{10,11}$'),actor uuid references public.profiles,primary key(model,staff));
create or replace function cb_msg.allowed(t timestamptz) returns boolean language sql stable as $$
 select enabled and public.notification_open(t) and extract(isodow from local_at)::int=any(days)
 and local_at::time>=start_at and local_at::time<end_at from cb_msg.settings, lateral (select t at time zone 'America/Sao_Paulo' local_at) x
$$;
create view cb_msg.people as
with stats as (
 select client_id,reseller_id,grouping(client_id,reseller_id) g,
 count(*) chips_total,count(*) filter(where status='ativo') chips_ativos,
 count(distinct nullif(regexp_replace(upper(vehicle_plate),'[^A-Z0-9]','','g'),'')) filter(where status='ativo') veiculos_ativos,
 count(*) filter(where status='em_cancelamento') cancelamentos,count(*) filter(where status='reativacao_solicitada') reativacoes
 from public.chips group by grouping sets ((client_id),(reseller_id),())
), people as (
 select id,name,cb_msg.phone(c) phone,btrim(email) email,'cliente' kind from public.customers c where active and stopped_at is null
 union all select id,coalesce(trade_name,legal_name,name),case when length(n) in (10,11) then '55'||n else n end,btrim(email),'revendedor' from public.resellers cross join lateral (select regexp_replace(phone,'[^0-9]','','g') n) x where active
 union all select id,full_name,'',btrim(email),'equipe' from public.profiles where active
)
select p.*,jsonb_build_object('empresa_nome','CarBlock Rastreadores','data_atual',to_char(now() at time zone 'America/Sao_Paulo','DD/MM/YYYY'),
 case kind when 'cliente' then 'cliente_nome' when 'revendedor' then 'revendedor_nome' else 'colaborador_nome' end,name,
 'competencia',to_char(now() at time zone 'America/Sao_Paulo','MM/YYYY'),
 'veiculos_entrada',coalesce(mov.ent,0)::text,'veiculos_saida',coalesce(mov.sai,0)::text,
 'chips_total',coalesce(chips_total,0)::text,'chips_ativos',coalesce(chips_ativos,0)::text,'veiculos_ativos',coalesce(veiculos_ativos,0)::text,
 'cancelamentos',coalesce(cancelamentos,0)::text,'reativacoes',coalesce(reativacoes,0)::text) vars
from people p left join stats s on case kind when 'cliente' then g=1 and client_id=id when 'revendedor' then g=2 and reseller_id=id else g=3 end
 left join (select reseller_id rid,sum(quantity) filter(where kind='entrada') ent,sum(quantity) filter(where kind='saida') sai
 from public.reseller_vehicle_movements where competence=to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM') group by reseller_id) mov
 on p.kind='revendedor' and mov.rid=p.id;

create function cb_msg.render(b text,v jsonb) returns text language plpgsql as $$
declare k text;
begin
 for k in select jsonb_object_keys(v) loop
 if strpos(b,'{{'||k||'}}')>0 then
 if nullif(btrim(v->>k),'') is null or v->>k ~ '[{}]' then raise invalid_parameter_value;end if;
 b:=replace(b,'{{'||k||'}}',v->>k);
 end if;
 end loop;
 if b ~ '[{}]' or nullif(btrim(b),'') is null then raise invalid_parameter_value;end if;
 return b;
end $$;
create function cb_msg.enqueue(uid uuid,p jsonb,automatic boolean default false) returns void language plpgsql as $$
declare m cb_msg.models; c cb_msg.people; t timestamptz; a text; b text;
begin
 select * into strict m from cb_msg.models where id=(p->>'model')::uuid and active and kind<>'fatura' and revision=(p->>'revision')::int for share;
 select * into strict c from cb_msg.people where id=(p->>'recipient')::uuid and kind=m.kind;
 if m.kind='equipe' then c.phone:=p->>'phone';end if;
 if c.phone is distinct from p->>'phone' or c.email is distinct from p->>'email' or coalesce(c.email,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' or p->>'consent' is distinct from 'true' then raise invalid_parameter_value;end if;
 t:=coalesce((p->>'date')::timestamp at time zone 'America/Sao_Paulo',clock_timestamp());
 if t<now()-interval '1 minute' then raise invalid_parameter_value;end if;
 select full_name into strict a from public.profiles where id=uid and public.is_active_admin(id);
 b:=cb_msg.render(m.body,c.vars);
 if not automatic and (p->>'body' is distinct from b or p->>'subject' is distinct from cb_msg.render(m.subject,c.vars)) then raise invalid_parameter_value;end if;
 insert into cb_msg.queue(customer,client,phone,body,actor,author,due,model,recipient,email,subject,auto_day)
 values(case when m.kind='cliente' then c.id end,c.name,c.phone,b,uid,a,t,m.id,c.id,c.email,cb_msg.render(m.subject,c.vars),case when automatic then (now() at time zone 'America/Sao_Paulo')::date end);
end $$;
create function cb_msg.email(q cb_msg.queue) returns text language plpgsql as $$
declare cfg jsonb; pwd text; secret text; r extensions.http_response; url constant text:='https://zebkdaihkkcjikndaduo.supabase.co/functions/v1/send-email';
begin
 select value into cfg from public.app_settings where key='smtp';
 select decrypted_secret into pwd from vault.decrypted_secrets where name='carblock_smtp_pass';
 select decrypted_secret into secret from vault.decrypted_secrets where name='carblock_email_bridge_secret';
 if cfg->>'bridge_url' is distinct from url or pwd is null or secret is null or q.subject ~ '[[:cntrl:]]' then return 'configuração inválida';end if;
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','20000');
 if not cb_msg.allowed(clock_timestamp()) then return 'fora do horário';end if;
 select * into r from extensions.http(('POST',url,array[extensions.http_header('x-carblock-secret',secret)],'application/json',
 (jsonb_build_object('host',cfg->>'host','port',coalesce((cfg->>'port')::int,465),'secure',coalesce((cfg->>'secure')::boolean,true),
 'user',cfg->>'user','pass',pwd,'from',coalesce(nullif(cfg->>'from_name',''),'CarBlock Rastreadores')||' <'||coalesce(nullif(cfg->>'from',''),cfg->>'user')||'>',
 'to',q.email,'subject',q.subject,'text',q.body))::text)::extensions.http_request);
 if r.status between 200 and 299 and coalesce(r.content::jsonb->>'ok',r.content::jsonb->>'success','')='true' then return 'aceito';end if;
 if r.status>=400 then return 'erro HTTP '||r.status;end if;
 return 'a conferir';
exception when others then return 'a conferir';end $$;
-- Reserva o minuto final para concluir os dois pedidos dentro da janela.
create function cb_msg.ready(t timestamptz) returns boolean language sql stable as $$
 select cb_msg.allowed(t) and (t at time zone 'America/Sao_Paulo')::time < end_at-interval '1 minute' from cb_msg.settings
$$;
create or replace function cb_msg.finish(q cb_msg.queue) returns void language plpgsql as $$
declare m cb_msg.models; c cb_msg.people; res jsonb; w text; e text;
begin
 select * into m from cb_msg.models where id=q.model and active for share;
 select * into c from cb_msg.people where id=q.recipient and kind=m.kind;
 if c.id is null or c.email is distinct from q.email or (m.kind<>'equipe' and c.phone is distinct from q.phone)
 or not coalesce(public.is_active_admin(q.actor),false) or (q.auto_day is not null and
 (not exists(select from cb_msg.alerts where model=q.model and staff=q.recipient and phone=q.phone)
 or q.auto_day<>(now() at time zone 'America/Sao_Paulo')::date or (c.vars->>'cancelamentos'='0' and c.vars->>'reativacoes'='0'))) then
 update cb_msg.queue set state='cancelled',detail='Modelo, contato ou pendência mudou.' where id=q.id;return;end if;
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
create function cb_msg.daily() returns void language plpgsql as $$
declare x record;
begin
 if not exists(select from public.chips where status in ('em_cancelamento','reativacao_solicitada')) then return;end if;
 for x in select a.*,m.revision,btrim(p.email) email from cb_msg.alerts a join cb_msg.models m on m.id=a.model and m.active join public.profiles p on p.id=a.staff and p.active
 where public.is_active_admin(a.actor) and not exists(select from cb_msg.queue q where q.model=a.model and q.recipient=a.staff and auto_day=(now() at time zone 'America/Sao_Paulo')::date)
 loop
 begin
 perform cb_msg.enqueue(x.actor,jsonb_build_object('model',x.model,'revision',x.revision,'recipient',x.staff,'phone',x.phone,'email',x.email,'consent',true),true);
 exception when unique_violation or invalid_parameter_value then null;end;
 end loop;
end $$;
create or replace procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira o celular.' where state='sending' and attempted<now()-interval '10 minutes';
 if not cb_msg.ready(clock_timestamp()) then return; end if;
 select * into cfg from cb_msg.settings for update;
 if exists(select from cb_msg.queue where attempted>clock_timestamp()-make_interval(mins=>cfg.gap) or state='sending') then return; end if;
 perform cb_msg.daily();
 select * into q from cb_msg.queue where state='pending' and exists(select from cb_msg.models m where m.id=model and m.active) and due<=clock_timestamp() order by due,created limit 1 for update skip locked;
 if not found then return; end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;
create or replace function public.msg_admin(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare mid uuid; op text:=p->>'op'; cfg cb_msg.settings; t timestamptz; a text; page int:=greatest(coalesce((p->>'page')::int,0),0);
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege; end if;
 if op='save' and (p->>'kind'='fatura' and p->>'active'='true' or p->>'subject' ~ '[[:cntrl:]]') then raise invalid_parameter_value; end if;
 if op='settings' then
 update cb_msg.settings set days=array(select jsonb_array_elements_text(p->'days')::int),enabled=(p->>'enabled')::boolean,start_at=(p->>'start')::time,end_at=(p->>'end')::time,gap=(p->>'gap')::int where singleton returning * into cfg;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'whatsapp_cron','whatsapp',uid,to_jsonb(cfg));
 elsif op='add' then

 perform cb_msg.enqueue(uid,p);
 elsif op='save' then
 mid:=(p->>'id')::uuid;
 if mid is null then
 insert into cb_msg.models(name,kind,subject,body,active) values(p->>'name',p->>'kind',p->>'subject',p->>'body',(p->>'active')::boolean) returning id into mid;
 else
 update cb_msg.models set name=p->>'name',subject=p->>'subject',body=p->>'body',active=(p->>'active')::boolean,revision=revision+1
 where id=mid and kind=p->>'kind' and revision=(p->>'revision')::int;
 if not found then raise invalid_parameter_value;end if;
 end if;
 if p->>'active'='false' then
 update cb_msg.queue set state='cancelled',changed_by=uid,detail='Modelo desativado' where model=mid and state='pending';
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'modelo_salvo','whatsapp',mid,p);
 elsif op='alert' then
 mid:=(p->>'model')::uuid;
 delete from cb_msg.alerts where model=mid and staff=(p->>'recipient')::uuid;
 update cb_msg.queue set state='cancelled',changed_by=uid where model=mid and recipient=(p->>'recipient')::uuid and auto_day is not null and state='pending';
 if p->>'enabled'='true' then
 insert into cb_msg.alerts select mid,id,p->>'phone',uid from public.profiles where active and id=(p->>'recipient')::uuid and email like '%@%.%' and exists(select from cb_msg.models where id=mid and kind='equipe' and active);
 if not found then raise invalid_parameter_value;end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'alerta_equipe','whatsapp',mid,p);
 elsif op='cancel' then
 update cb_msg.queue set state='cancelled',changed_by=uid where id=(p->>'id')::uuid and state='pending';
 if not found then raise exception 'Já processada'; end if;
 end if;
 return jsonb_build_object('settings',(select to_jsonb(s) from cb_msg.settings s),
 'last',(select max(start_time) from cron.job_run_details where jobid=(select jobid from cron.job where jobname='carblock_msg_minuto')),
 'counts',(select jsonb_object_agg(state,n) from (select state,count(*) n from cb_msg.queue group by state) t),

 'models',(select jsonb_agg(m order by name) from cb_msg.models m),
 'alerts',(select coalesce(jsonb_agg(z),'[]') from cb_msg.alerts z),
 'clients',(select jsonb_agg(x order by name) from cb_msg.people x),
 'rows',(select jsonb_agg(x) from (select id,client,phone,email,subject,author,due,body,state,detail,attempted from cb_msg.queue
 where coalesce(p->>'filter','') in ('',state) order by created desc,id limit 25 offset page*25) x));
end $$;
revoke all on all routines in schema cb_msg from public,anon,authenticated,service_role;
