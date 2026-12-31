create table cb_msg.variables(
 kind text not null check(kind in ('cliente','revendedor')),
 code text not null check(code ~ '^[a-z][a-z0-9_]{1,47}$' and code not in ('empresa_nome','data_atual','cliente_nome','revendedor_nome','colaborador_nome','competencia','veiculos_entrada','veiculos_saida','chips_total','chips_ativos','veiculos_ativos','cancelamentos','reativacoes','constructor','prototype')),
 title text not null check(length(btrim(title)) between 1 and 80),
 mode text not null check(mode in ('texto','campo','quantidade','soma','lista')),
 source text not null check(source in ('nome','telefone','email','documento','chips','placas','mensal','venda')),
 filter text not null check(filter in ('todos','ativo','cancelado','inativo','em_cancelamento','aguardando_ativacao','reativacao_solicitada')),
 pattern text not null check(length(pattern)<=1000),
 separator text not null check(separator in ('linha','bloco','virgula')),
 active boolean not null, revision int not null default 1,
 primary key(kind,code),
 check(case mode when 'campo' then source in ('nome','telefone','email','documento')
 when 'quantidade' then source in ('chips','placas')
 when 'soma' then (kind='cliente' and source='mensal') or (kind='revendedor' and source='venda')
 when 'texto' then btrim(pattern)<>'' and pattern !~ '[{}]'
 else pattern ~ '[{][{]' and regexp_replace(pattern,'[{][{](placa|veiculo|linha|imei|iccid|rastreador|status|indice)[}][}]','','g') !~ '[{}]' end)
);
insert into cb_msg.variables(kind,code,title,mode,source,filter,pattern,separator,active)
select k,code,title,'lista','chips',f,pat,sep,true from (values ('cliente'),('revendedor')) a(k) cross join (values
 ('lista_placas','Placas','ativo','{{placa}}','linha'),
 ('lista_imeis','IMEIs','ativo','{{imei}}','linha'),
 ('lista_iccids','ICCIDs','ativo','{{iccid}}','linha'),
 ('lista_linhas','Linhas','ativo','{{linha}}','linha'),
 ('lista_rastreadores','Rastreadores','ativo','{{rastreador}} · {{imei}}','linha'),
 ('lista_veiculos','Veículos','ativo','{{veiculo}} · {{placa}}','linha'),
 ('lista_chips_cancelados','Chips cancelados','cancelado','{{linha}} · {{iccid}}','linha'),
 ('relatorio_equipamentos','Relatório de equipamentos','ativo','🚗 *Veículo {{indice}}* · {{placa}}
Linha — {{linha}}
IMEI — {{imei}}
Situação — {{status}}','bloco')) b(code,title,f,pat,sep);
insert into cb_msg.variables(kind,code,title,mode,source,filter,pattern,separator,active) values
('cliente','cliente_email','E-mail','campo','email','todos','','linha',true),
('cliente','cliente_telefone','Telefone','campo','telefone','todos','','linha',true),
('cliente','valor_atual','Mensal equivalente dos chips ativos','soma','mensal','ativo','','linha',true),
('revendedor','total_veiculos','Placas ativas distintas','quantidade','placas','ativo','','linha',true),
('revendedor','chips_cancelados','Chips cancelados','quantidade','chips','cancelado','','linha',true);

create function cb_msg.resolve(v cb_msg.variables,c cb_msg.people) returns text language plpgsql stable set search_path='' as $$
declare result text; total numeric; unit_price numeric; row_data record; item text; k text; val text;
begin
 if c.kind is distinct from v.kind or c.id is null then raise invalid_parameter_value;end if;
 if v.mode='texto' then return v.pattern;end if;
 if v.mode='campo' then
 return case v.source when 'nome' then c.name when 'email' then c.email when 'telefone' then c.phone when 'documento' then
 case when c.kind='cliente' then (select document from public.customers where id=c.id) else (select document from public.resellers where id=c.id) end end;
 end if;
 if v.mode='soma' and c.kind='revendedor' then
 select chip_unit_cents into unit_price from public.resellers where id=c.id;
 end if;
 if v.mode in ('quantidade','soma') then
 select case when v.mode='quantidade' and v.source='placas' then count(distinct nullif(regexp_replace(upper(vehicle_plate),'[^A-Z0-9]','','g'),''))
 when v.mode='quantidade' then count(*)
 when c.kind='revendedor' then count(*)*unit_price
 when count(*)>0 and bool_and(coalesce(plan_cents,0)>0 and coalesce(plan_months,0)>0) then sum(plan_cents::numeric/nullif(plan_months,0)) end
 into total from public.chips where (case when c.kind='cliente' then client_id else reseller_id end)=c.id and (v.filter='todos' or status::text=v.filter);
 if v.mode='quantidade' then return total::text;end if;
 if total is null or total<=0 then return null;end if;
 return 'R$ '||translate(to_char(total/100,'FM999,999,999,990.00'),',.','.,');
 end if;
 for row_data in select jsonb_build_object('indice',row_number() over(order by vehicle_plate,msisdn,id),'placa',vehicle_plate,'veiculo',vehicle_model,'linha',msisdn,'imei',imei,'iccid',iccid,'rastreador',tracker_model,'status',replace(status::text,'_',' ')) fields
 from public.chips where (case when c.kind='cliente' then client_id else reseller_id end)=c.id and (v.filter='todos' or status::text=v.filter) order by vehicle_plate,msisdn,id loop
 item:=v.pattern;
 for k,val in select * from jsonb_each_text(row_data.fields) loop
 if strpos(item,'{{'||k||'}}')>0 then
 if nullif(btrim(val),'') is null or val~'[{}]' then val:='[faltando '||k||']';end if;
 item:=replace(item,'{{'||k||'}}',val);
 end if;
 end loop;
 result:=concat_ws(case v.separator when 'linha' then chr(10) when 'bloco' then chr(10)||chr(10) else ', ' end,result,item);
 end loop;
 return result;
end $$;
create function cb_msg.extra(c cb_msg.people,b text) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(v.code,cb_msg.resolve(v,c)),'{}'::jsonb) from cb_msg.variables v
 where v.active and v.kind=c.kind and strpos(b,'{{'||v.code||'}}')>0
$$;
create function public.msg_variables(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v cb_msg.variables; c cb_msg.people; op text:=p->>'op'; old_v cb_msg.variables;
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if op in ('preview','save') then
 v:=jsonb_populate_record(null::cb_msg.variables,p->'variable');
 if op='preview' then
 select * into strict c from cb_msg.people where id=(p->>'recipient')::uuid and kind=v.kind;
 return jsonb_build_object('value',cb_msg.resolve(v,c));
 end if;
 select * into old_v from cb_msg.variables where kind=v.kind and code=v.code for update;
 if v.revision=0 then
 v.revision:=1;
 insert into cb_msg.variables select v.*;
 else
 update cb_msg.variables set title=v.title,mode=v.mode,source=v.source,filter=v.filter,pattern=v.pattern,separator=v.separator,active=v.active,revision=revision+1
 where kind=v.kind and code=v.code and revision=v.revision returning * into v;
 if not found then raise invalid_parameter_value;end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(uid,'variavel_salva','whatsapp',uid,jsonb_build_object('antes',old_v,'depois',v,'autor',(select full_name from public.profiles where id=uid)));
 elsif op='resolve' then
 select * into strict c from cb_msg.people where id=(p->>'recipient')::uuid and kind=p->>'kind';
 return cb_msg.extra(c,p->>'body');
 elsif op='history' then
 return (select coalesce(jsonb_agg(h),'[]') from (select created_at,after_data->>'autor' author,after_data->'depois' variable from public.audit_log where entity_type='whatsapp' and action='variavel_salva' and after_data#>>'{depois,kind}'=p->>'kind' and after_data#>>'{depois,code}'=p->>'code' order by created_at desc limit 50) h);
 end if;
 return (select coalesce(jsonb_agg(x order by title),'[]') from cb_msg.variables x);
end $$;
revoke all on function public.msg_variables(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_variables(uuid,jsonb) to service_role;
revoke all on function cb_msg.resolve(cb_msg.variables,cb_msg.people),cb_msg.extra(cb_msg.people,text) from public,anon,authenticated,service_role;
create or replace function cb_msg.enqueue(uid uuid,p jsonb,automatic boolean default false) returns void language plpgsql as $$
declare m cb_msg.models; c cb_msg.people; t timestamptz; a text; b text;
begin
 select * into strict m from cb_msg.models where id=(p->>'model')::uuid and active and kind<>'fatura' and revision=(p->>'revision')::int for share;
 select * into strict c from cb_msg.people where id=(p->>'recipient')::uuid and kind=m.kind;
 if m.kind='equipe' then c.phone:=p->>'phone';end if;
 if c.phone is distinct from p->>'phone' or c.email is distinct from p->>'email' or coalesce(c.email,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' or p->>'consent' is distinct from 'true' then raise invalid_parameter_value;end if;
 t:=coalesce((p->>'date')::timestamp at time zone 'America/Sao_Paulo',clock_timestamp());
 if t<now()-interval '1 minute' then raise invalid_parameter_value;end if;
 select full_name into strict a from public.profiles where id=uid and public.is_active_admin(id);
 c.vars:=c.vars||cb_msg.extra(c,m.subject||chr(10)||m.body);
 if strpos(cb_msg.render(m.body,c.vars)||cb_msg.render(m.subject,c.vars),'[faltando ')>0 or cb_msg.render(m.subject,c.vars) ~ '[[:cntrl:]]' then raise invalid_parameter_value;end if;
 b:=cb_msg.render(m.body,c.vars);
 if not automatic and (p->>'body' is distinct from b or p->>'subject' is distinct from cb_msg.render(m.subject,c.vars)) then raise invalid_parameter_value;end if;
 insert into cb_msg.queue(customer,client,phone,body,actor,author,due,model,recipient,email,subject,auto_day)
 values(case when m.kind='cliente' then c.id end,c.name,c.phone,b,uid,a,t,m.id,c.id,c.email,cb_msg.render(m.subject,c.vars),case when automatic then (now() at time zone 'America/Sao_Paulo')::date end);
end $$;
