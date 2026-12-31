alter table cb_msg.models add column line_event text;
create unique index line_model on cb_msg.models(kind,line_event) where line_event is not null;

insert into cb_msg.models(name,kind,subject,body,active,line_event)
select title||' · '||audience,kind,'CarBlock • '||title,
'Olá, *{{'||kind||'_nome}}*!'||E'\n\n'||message||E'\n\n'||
'📱 Linha: {{linha}}
ICCID: {{iccid}}
IMEI do rastreador: {{imei}}
Veículo: {{veiculo}}
Placa: {{placa}}

Taxa de '||operation||': {{taxa}}'||case when stage in ('sent','retry') then E'\nPrazo de conferência: 72 horas úteis, até {{prazo}} (horário de Brasília). O prazo depende da operadora.' else '' end||
E'\n\nEm caso de dúvida, responda a esta mensagem.\n*CarBlock Rastreadores*',true,operation||'_'||stage
from (values ('cliente','Clientes'),('revendedor','Revendedores')) a(kind,audience)
cross join (values
 ('cancelamento','request','Cancelamento solicitado','📝 Registramos seu pedido de cancelamento da linha abaixo. Vamos avisar quando ele for encaminhado à operadora.'),
 ('cancelamento','sent','Cancelamento em andamento','📡 Encaminhamos o pedido de cancelamento à operadora. Aguardamos a confirmação.'),
 ('cancelamento','retry','Cancelamento reenviado','🔄 A operadora ainda não confirmou o cancelamento. Reenviamos o pedido para a mesma linha.'),
 ('cancelamento','done','Cancelamento concluído','✅ Confirmamos o cancelamento da linha abaixo.'),
 ('reativação','request','Reativação solicitada','📝 Registramos seu pedido de reativação da linha abaixo.'),
 ('reativação','sent','Reativação em andamento','📡 Sua linha está em processo de reativação. Aguardamos a confirmação da operadora.'),
 ('reativação','retry','Reativação reenviada','🔄 A reativação ainda não foi confirmada. Reenviamos o pedido à operadora.'),
 ('reativação','done','Reativação concluída','✅ Confirmamos a reativação da linha abaixo.')
) b(operation,stage,title,message);

insert into cb_msg.models(name,kind,subject,body,active) values
('Encaminhamento confirmado • Serasa e SPC','cliente','CarBlock • Comunicado financeiro',
'Olá, {{cliente_nome}}.

Informamos que a pendência financeira do seu cadastro foi encaminhada à Serasa e ao SPC. Para consultar os detalhes, contestar a informação ou combinar a regularização, fale com nosso setor financeiro pelos canais oficiais da CarBlock.

Se já efetuou o pagamento, entre em contato para conferirmos a baixa.

CarBlock Rastreadores',false);

create table cb_msg.line_requests(
 id uuid primary key default gen_random_uuid(), chip uuid not null references public.chips,
 actor uuid not null references public.profiles, kind text not null check(kind in ('cliente','revendedor')),
 recipient uuid not null, operation text not null check(operation in ('cancelamento','reativação')),
 fee int not null check(fee>=0), vars jsonb not null, created timestamptz not null default clock_timestamp(),
 stage text not null default 'request', attempts int not null default 0, closed boolean not null default false
);
create unique index line_open on cb_msg.line_requests(chip) where not closed;
create table cb_msg.line_events(
 id bigint generated always as identity primary key, request uuid references cb_msg.line_requests,
 chip uuid not null references public.chips, operation text not null, stage text not null,
 cost int, created timestamptz default clock_timestamp(), result text, message uuid references cb_msg.queue
);
revoke all on cb_msg.line_requests,cb_msg.line_events from public,anon,authenticated,service_role;

create function cb_msg.line_notice(r cb_msg.line_requests, step text, started timestamptz, cost_cents int default null)
returns void language plpgsql security definer set search_path='' as $$
declare m cb_msg.models; c cb_msg.people; v jsonb; deadline timestamptz; msg uuid; note text;
begin
 begin
 select * into m from cb_msg.models where kind=r.kind and line_event=r.operation||'_'||step and active for share;
 select * into c from cb_msg.people where kind=r.kind and id=r.recipient;
 if m.id is null then note:='Modelo inativo';
 elsif coalesce(c.phone,'') !~ '^55[1-9][0-9]{9,10}$' or coalesce(c.email,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' then note:='Confira WhatsApp e e-mail';
 elsif not coalesce(public.is_active_admin(r.actor),false) then note:='Administrador inativo';
 else
 if step in ('sent','retry') then
 deadline:=case when r.operation='cancelamento' then public.business_deadline(started,72) else public.reactivation_deadline(started) end;
 end if;
 v:=c.vars||r.vars||jsonb_build_object('taxa','R$ '||replace((r.fee/100.0)::numeric(10,2)::text,'.',','),
 'prazo',coalesce(to_char(deadline at time zone 'America/Sao_Paulo','DD/MM/YYYY "às" HH24:MI'),'Sem previsão'));
 insert into cb_msg.queue(customer,client,phone,body,actor,author,due,model,recipient,email,subject)
 values(case when r.kind='cliente' then c.id end,c.name,c.phone,cb_msg.render(m.body,v),r.actor,
 (select full_name from public.profiles where id=r.actor),clock_timestamp(),m.id,c.id,c.email,cb_msg.render(m.subject,v))
 returning id into msg;
 note:='Na fila';
 end if;
 exception when others then note:='Não enfileirada. Revise o modelo e os contatos ('||sqlstate||')';
 end;
 insert into cb_msg.line_events(request,chip,operation,stage,cost,result,message)
 values(r.id,r.chip,r.operation,step,cost_cents,note,msg);
 update cb_msg.line_requests set stage=step,closed=step='done',attempts=attempts+case when step in ('sent','retry') then 1 else 0 end where id=r.id;
end $$;
revoke all on function cb_msg.line_notice(cb_msg.line_requests,text,timestamptz,int) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.record_reseller_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 owner_id uuid := coalesce(old.reseller_id,new.reseller_id);
 period date := date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 event_kind text;
 amount int; req cb_msg.line_requests;
begin
 if old.status is not distinct from new.status then return new; end if;
 if new.status='cancelado' and old.status <> 'reativacao_solicitada'
    and coalesce(new.exit_kind,'cancelamento')='cancelamento' then
   event_kind:='cancel'; amount:=new.cancellation_fee_cents;
 elsif new.status='ativo' and old.status in ('cancelado','reativacao_solicitada') then
   event_kind:='resume'; amount:=new.reactivation_fee_cents;
 else return new;
 end if;
 select * into req from cb_msg.line_requests where chip=new.id and not closed
 and operation=case when event_kind='cancel' then 'cancelamento' else 'reativação' end;
 if req.id is not null and req.kind='revendedor' and (owner_id is null or owner_id=req.recipient) then
   owner_id:=req.recipient; amount:=req.fee;
 end if;
 if owner_id is null then return new; end if;
 perform 1 from public.resellers where id=owner_id for update;
 while exists(select from public.reseller_invoices where reseller_id=owner_id and competence=to_char(period,'YYYY-MM')) loop
   period:=(period+interval '1 month')::date;
 end loop;
 insert into public.reseller_fee_events(reseller_id,chip_id,competence,kind,cents)
 values(owner_id,new.id,to_char(period,'YYYY-MM'),event_kind,amount);
 return new;
end $function$;
create function cb_msg.line_transition() returns trigger language plpgsql security definer set search_path='' as $$
declare r cb_msg.line_requests; op text; step text; started timestamptz; cost int;
begin
 select * into r from cb_msg.line_requests where chip=new.id and not closed for update;
 if r.id is not null and ((old.status='em_cancelamento' and new.status not in ('em_cancelamento','cancelado'))
 or (old.status='reativacao_solicitada' and new.status not in ('reativacao_solicitada','ativo'))
 or new.disposed_at is not null or (new.client_id is not null and (r.kind<>'cliente' or new.client_id<>r.recipient))
 or (new.reseller_id is not null and (r.kind<>'revendedor' or new.reseller_id<>r.recipient))) then
 update cb_msg.line_requests set closed=true,stage='closed' where id=r.id;
 update cb_msg.queue set state='cancelled',detail='Vínculo ou processo alterado' where state='pending' and id in(select message from cb_msg.line_events where request=r.id);
 r.id:=null;
 end if;
 if new.status='em_cancelamento' and (old.status<>new.status or old.cancellation_sent_at is distinct from new.cancellation_sent_at) then
 op:='cancelamento';started:=new.cancellation_sent_at;step:=case when old.status=new.status then 'retry' else 'sent' end;
 elsif new.status='reativacao_solicitada' and (old.status<>new.status or old.reactivation_requested_at is distinct from new.reactivation_requested_at) then
 op:='reativação';started:=new.reactivation_requested_at;step:=case when old.status=new.status then 'retry' else 'sent' end;
 elsif new.status='cancelado' and old.status not in ('cancelado','reativacao_solicitada') and coalesce(new.exit_kind,'cancelamento')='cancelamento' then
 op:='cancelamento';step:='done';select cancellation_fee_cents into cost from public.price_table limit 1;cost:=coalesce(cost,new.cancellation_fee_cents);
 elsif new.status='ativo' and old.status in ('reativacao_solicitada','cancelado') then
 op:='reativação';step:='done';select reactivation_fee_cents into cost from public.price_table limit 1;cost:=coalesce(cost,new.reactivation_fee_cents);
 else return new;end if;
 if r.id is not null and r.operation=op then
 perform cb_msg.line_notice(r,step,started,cost);
 elsif step='done' then
 insert into cb_msg.line_events(chip,operation,stage,cost) values(new.id,op,step,cost);
 end if;
 return new;
end $$;
revoke all on function cb_msg.line_transition() from public,anon,authenticated,service_role;
create trigger zzzz_line_transition after update on public.chips for each row execute function cb_msg.line_transition();

create function public.msg_lines(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare ch public.chips; previous jsonb; r cb_msg.line_requests; person cb_msg.people; op text:=p->>'operation'; fee int; price int;
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege; end if;
 select coalesce(reactivation_fee_cents,1000) into price from public.price_table limit 1;
 price:=coalesce(price,1000);
 if p->>'action'='list' then
 return jsonb_build_object('price',price,'rows',coalesce((select jsonb_agg(x) from (
 select req.id,req.operation,req.vars->>'iccid' iccid,req.vars->>'linha' line,req.fee,req.closed,req.attempts,req.stage,
 req.vars->>'nome' person,e.cost,case when q.id is null then e.result else q.state end result
 from cb_msg.line_requests req left join lateral(select * from cb_msg.line_events where request=req.id order by id desc limit 1) e on true
 left join cb_msg.queue q on q.id=e.message order by req.closed,req.created desc limit 200)x),'[]'::jsonb));
 end if;
 if p->>'action' in ('retry','close') then
 select * into strict ch from public.chips where id=(select chip from cb_msg.line_requests where id=(p->>'id')::uuid) for update;
 select * into strict r from cb_msg.line_requests where id=(p->>'id')::uuid and not closed and attempts=(p->>'attempts')::int for update;
 if p->>'action'='close' then
 if r.stage<>'request' then raise invalid_parameter_value;end if;
 update cb_msg.line_requests set closed=true, stage='closed' where id=r.id;
 update cb_msg.queue set state='cancelled',detail='Pedido encerrado' where state='pending' and id in(select message from cb_msg.line_events where request=r.id);
 elsif r.operation='reativação' and ch.status='reativacao_solicitada' then
 perform cb_msg.line_notice(r,'retry',now());
 else raise invalid_parameter_value;end if;
 return '{}'::jsonb;
 end if;
 select * into strict ch from public.chips where iccid=p->>'iccid' and disposed_at is null for update;
 if p->>'action'='find' then
 return jsonb_build_object('id',ch.id,'revision',ch.revision,'line',ch.msisdn,'owner',coalesce(ch.client_id,ch.reseller_id),
 'kind',case when ch.reseller_id is not null then 'revendedor' else 'cliente' end,'status',ch.status,'imei',ch.imei,'vehicle',ch.vehicle_model,'plate',ch.vehicle_plate);
 end if;
 if p->>'action'<>'register' or ch.id is distinct from (p->>'id')::uuid or ch.revision is distinct from (p->>'revision')::int
 or (op='cancelamento' and ch.status not in ('ativo','inativo','aguardando_ativacao'))
 or (op='reativação' and (ch.status not in ('cancelado','inativo') or (ch.status='inativo' and ch.cancellation_effective_at is null))) then raise invalid_parameter_value;end if;
 select * into strict person from cb_msg.people where id=(p->>'recipient')::uuid and kind=p->>'kind' and kind in ('cliente','revendedor');
 if (ch.client_id is not null and (person.id<>ch.client_id or person.kind<>'cliente')) or
 (ch.reseller_id is not null and (person.id<>ch.reseller_id or person.kind<>'revendedor')) then raise invalid_parameter_value;end if;
 fee:=case when (p->>'fee')::int=0 then 0 when op='reativação' then price when person.kind='cliente' then 2000 else 1500 end;
 if fee is distinct from (p->>'fee')::int then raise invalid_parameter_value;end if;
 if op='reativação' then
   select vars into previous from cb_msg.line_requests where chip=ch.id and operation='cancelamento'
    and stage='done' and kind=person.kind and recipient=person.id and vars->>'iccid'=ch.iccid
    and created<=ch.cancellation_effective_at order by created desc limit 1;
 end if;
 insert into cb_msg.line_requests(chip,actor,kind,recipient,operation,fee,vars)
 values(ch.id,uid,person.kind,person.id,op,fee,jsonb_build_object('nome',person.name,'linha',coalesce(nullif(ch.msisdn,''),'Não informada'),
 'iccid',ch.iccid,'imei',coalesce(nullif(ch.imei,''),previous->>'imei','Não informado'),'veiculo',coalesce(nullif(ch.vehicle_model,''),previous->>'veiculo','Não informado'),
 'placa',coalesce(nullif(ch.vehicle_plate,''),previous->>'placa','Não informada'))) returning * into r;
 perform cb_msg.line_notice(r,'request',null);
 return '{}'::jsonb;
end $$;
revoke all on function public.msg_lines(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_lines(uuid,jsonb) to service_role;

-- Line-bound templates require the chip and the confirmed recipient.
do $$
declare f text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
begin
 if strpos(f,'and active and kind in')=0 then raise exception 'Confira a versão de msg_campaign'; end if;
 execute replace(f,'and active and kind in','and active and line_event is null and kind in');
end $$;
