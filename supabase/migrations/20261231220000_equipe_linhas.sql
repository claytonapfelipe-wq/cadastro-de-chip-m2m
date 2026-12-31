alter table cb_msg.bell drop constraint bell_categories_check,
 add constraint bell_categories_check check(categories <@ array['estoque','conferencia','ativacao','reativacao','tarefa','aviso','linhas']);
alter table cb_msg.queue add column team_chip uuid references public.chips,
 add column team_started timestamptz;
create index pending_team_chip on cb_msg.queue(team_chip) where team_chip is not null and state='pending';

insert into cb_msg.models(kind,line_event,name,subject,body,active)
select 'equipe',event,'Equipe • '||title,'CarBlock • '||title||' • {{linha}}',
'Equipe CarBlock, '||body||E'\n\n📱 Linha: {{linha}}\nICCID: {{iccid}}\n\n*CarBlock Rastreadores*',true
from (values
 ('cancel_sent','Linha enviada para cancelamento','encaminhamos o pedido de cancelamento em {{data_envio}}. 📅 A conferência está prevista para {{prazo}} (Brasília). Vamos lembrar vocês se a linha continuar pendente.'),
 ('cancel_check','Conferir cancelamento','🔎 confiram com a operadora se a linha abaixo foi cancelada. Registrem o resultado na aba Conferências.'),
 ('cancel_done','Cancelamento concluído','✅ o cancelamento da linha abaixo foi confirmado no sistema.'),
 ('resume_sent','Linha enviada para reativação','registramos a solicitação de reativação em {{data_envio}}. 📅 A conferência está prevista para {{prazo}} (Brasília). Vamos lembrar vocês se a linha continuar pendente.'),
 ('resume_check','Conferir reativação','🔎 verifiquem se a linha abaixo voltou a funcionar. Registrem o resultado na aba Reativação.'),
 ('resume_done','Reativação concluída','✅ a reativação da linha abaixo foi confirmada no sistema.')
) t(event,title,body);

create function cb_msg.team_line_change() returns trigger language plpgsql security definer set search_path='' as $$
declare event text; started timestamptz; deadline timestamptz; vars jsonb; sub record; m cb_msg.models;
begin
 if old.status=new.status and old.cancellation_sent_at is not distinct from new.cancellation_sent_at
 and old.reactivation_requested_at is not distinct from new.reactivation_requested_at then return new; end if;
 update cb_msg.queue set state='cancelled',detail='Etapa da linha alterada'
 where team_chip=new.id and state='pending' and model in
 (select id from cb_msg.models where kind='equipe' and line_event in ('cancel_check','resume_check','cancel_sent','resume_sent'));
 if new.status='em_cancelamento' then
 event:='cancel'; started:=new.cancellation_sent_at;deadline:=public.business_deadline(started,72);
 elsif new.status='reativacao_solicitada' then
 event:='resume'; started:=new.reactivation_requested_at;deadline:=public.reactivation_deadline(started);
 elsif old.status='em_cancelamento' and new.status='cancelado' then
 event:='cancel';started:=old.cancellation_sent_at;
 elsif new.status='ativo' and old.status in ('reativacao_solicitada','cancelado','em_cancelamento') then
 event:='resume';started:=coalesce(old.reactivation_requested_at,now());
 else return new; end if;
 for sub in select b.staff,b.phone,b.actor,p.full_name,btrim(p.email) email,a.full_name author
 from cb_msg.bell b join public.profiles p on p.id=b.staff join public.profiles a on a.id=b.actor
 where 'linhas'=any(b.categories) and p.active and public.is_active_admin(b.actor)
 and btrim(p.email) ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
 loop
 vars:=jsonb_build_object('empresa_nome','CarBlock Rastreadores','colaborador_nome',sub.full_name,
 'linha',coalesce(nullif(new.msisdn,''),'Não informada'),'iccid',new.iccid,
 'imei',coalesce(nullif(new.imei,''),'Não informado'),'placa',coalesce(nullif(new.vehicle_plate,''),'Não informada'),
 'veiculo',coalesce(nullif(new.vehicle_model,''),'Não informado'),
 'data_atual',to_char(now() at time zone 'America/Sao_Paulo','DD/MM/YYYY'),
 'data_envio',to_char(coalesce(started,now()) at time zone 'America/Sao_Paulo','DD/MM/YYYY "às" HH24:MI'),
 'prazo',coalesce(to_char(deadline at time zone 'America/Sao_Paulo','DD/MM/YYYY "às" HH24:MI'),'Concluído'));
 for m in select * from cb_msg.models where kind='equipe' and active and
 line_event=any(case when deadline is null then array[event||'_done'] else array[event||'_sent',event||'_check'] end) for share
 loop
 begin
 insert into cb_msg.queue(client,phone,body,actor,author,due,model,recipient,email,subject,team_chip,team_started)
 values(sub.full_name,sub.phone,cb_msg.render(m.body,vars),sub.actor,sub.author,
 case when m.line_event in ('cancel_check','resume_check') then deadline else clock_timestamp() end,
 m.id,sub.staff,sub.email,cb_msg.render(m.subject,vars),new.id,started);
 exception when invalid_parameter_value or check_violation then
 insert into cb_msg.queue(client,phone,body,actor,author,due,model,recipient,email,subject,team_chip,state,detail)
 values(sub.full_name,sub.phone,'Revise o modelo da equipe',sub.actor,sub.author,now(),m.id,sub.staff,sub.email,m.name,new.id,'failed','Variáveis ou tamanho inválidos');
 end;
 end loop;
 end loop;
 return new;
end $$;
revoke all on function cb_msg.team_line_change() from public,anon,authenticated,service_role;
create trigger team_line_change after update on public.chips for each row execute function cb_msg.team_line_change();

-- Revalida a inscrição e a tentativa mesmo se o cron já reservou a mensagem.
do $$
declare f text:=pg_get_functiondef('cb_msg.finish(cb_msg.queue)'::regprocedure);
begin
 if strpos(f,'if q.bell_key is not null then')=0 then raise exception 'Confira a versão de finish';end if;
 execute replace(f,'if q.bell_key is not null then',$guard$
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
 if q.bell_key is not null then$guard$);
end $$;
