create function cb_msg.phone_br(raw text) returns text language plpgsql immutable strict as $$
declare digits text;
begin
 if btrim(raw) !~ '^[+]?[0-9[:space:]().-]+$' then return '';end if;
 digits:=regexp_replace(raw,'[^0-9]','','g');
 if digits ~ '^0055[0-9]{10,11}$' then digits:=substr(digits,3);end if;
 if digits ~ '^0[1-9][0-9]{11,12}$' then digits:=substr(digits,4);end if;
 if digits ~ '^0[0-9]{10,11}$' then digits:=substr(digits,2);end if;
 if length(digits) in (10,11) then digits:='55'||digits;end if;
 if digits ~ '^55[1-9][0-9][2-9][0-9]{7,8}$' then return digits;end if;
 return '';
end $$;
revoke all on function cb_msg.phone_br(text) from public,anon,authenticated,service_role;
create or replace function cb_msg.phone(c public.customers) returns text language sql immutable as $$
 select cb_msg.phone_br(coalesce(nullif(btrim(c.whatsapp),''),c.phone))
$$;
create or replace view cb_msg.people as
with stats as (
 select client_id,reseller_id,grouping(client_id,reseller_id) g,
 count(*) chips_total,count(*) filter(where status='ativo') chips_ativos,
 count(distinct nullif(regexp_replace(upper(vehicle_plate),'[^A-Z0-9]','','g'),'')) filter(where status='ativo') veiculos_ativos,
 count(*) filter(where status='em_cancelamento') cancelamentos,count(*) filter(where status='reativacao_solicitada') reativacoes
 from public.chips group by grouping sets ((client_id),(reseller_id),())
), people as (
 select id,name,cb_msg.phone(c) phone,btrim(email) email,'cliente' kind from public.customers c where active and stopped_at is null
 union all select id,coalesce(trade_name,legal_name,name),cb_msg.phone_br(phone),btrim(email),'revendedor' from public.resellers where active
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

create or replace function public.carblock_wa_log(actor uuid, event_name text, destination text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 if event_name not in ('connect_start','test_start','test_accepted','test_refused','test_unknown','verified','verification_failed')
   or destination !~ '^[0-9]{4}$' then raise invalid_parameter_value; end if;
 if event_name='test_start' then
  perform pg_advisory_xact_lock(hashtext('carblock_wa_test'));
  if cb_msg.wa_provider()<>'wapi' and exists(select from public.audit_log
   where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
  then return false; end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(actor,event_name,'whatsapp',actor,jsonb_build_object('final',destination));
 return true;
end $$;
create or replace function public.msg_campaign(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sample cb_msg.queue; mail_state text; op text:=p->>'op'; dest text:=p->>'phone'; body text:=p->>'body'; subject text:=p->>'subject';
 cfg cb_msg.settings; m cb_msg.models; c cb_msg.people; v jsonb; b text; s text; reason text;
 rows_data jsonb:='[]'; phones text[]:='{}'; bad boolean:=false; res jsonb; cid uuid; t timestamptz; author text; n int;
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if op='list' then
 return (select coalesce(jsonb_agg(x order by created desc),'[]') from (
 select a.id,a.title,a.due,a.created,f.full_name author,count(*) total,
 count(*) filter(where q.state='pending') pending,count(*) filter(where q.state='sent') sent,
 count(*) filter(where q.state in ('failed','unknown')) errors,count(*) filter(where q.state='cancelled') cancelled
 from cb_msg.campaigns a join cb_msg.queue q on q.campaign=a.id join public.profiles f on f.id=a.actor group by a.id,f.full_name order by a.created desc limit 100) x);
 elsif op='cancel' then
 cid:=(p->>'id')::uuid;
 update cb_msg.queue set state='cancelled',changed_by=uid,detail='Campanha cancelada' where campaign=cid and state='pending';
 get diagnostics n=row_count;
 return jsonb_build_object('count',n);
 end if;
 if nullif(btrim(body),'') is null or length(body)>2000 then raise invalid_parameter_value;end if;
 if op='sample' then
 dest:=cb_msg.phone_br(dest);
 sample.email:=nullif(btrim(p->>'email'),'');
 if sample.email is not null and (length(sample.email)>254 or sample.email !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$') then raise invalid_parameter_value;end if;
 if dest is null or dest !~ '^55[1-9][0-9]{9,10}$' or p->>'consent' is distinct from 'true' or body ~ '[{}]' or strpos(body,'[faltando ')>0 then raise invalid_parameter_value;end if;
 -- Um id por confirmação. Um novo teste nunca espera a fila ou outro destinatário.
 cid:=coalesce((p->>'request')::uuid,gen_random_uuid());
 perform pg_advisory_xact_lock(hashtext(cid::text));
 if exists(select from public.audit_log where entity_type='whatsapp' and action='amostra_whatsapp' and entity_id=cid) then
 return '{"state":"duplicate"}';end if;
 update cb_msg.settings set last_sample=clock_timestamp() where singleton is true;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'test_start','whatsapp',uid,jsonb_build_object('final',right(dest,4),'origem','mensageria'));
 res:=cb_msg.wapi('send',dest,body);
 if sample.email is not null then
  sample.body:=body;
  sample.subject:='CarBlock — teste de mensageria';
  mail_state:=cb_msg.send_email(sample,true);
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'amostra_whatsapp','whatsapp',cid,jsonb_build_object('final',right(dest,4),'resultado',res->>'state','email',mail_state,'referencia',res->>'ref','http',res->>'code'));
 return jsonb_build_object('state',res->>'state','mail',mail_state,'http',res->'code');
 end if;
 if op not in ('preview','schedule') or jsonb_array_length(p->'ids') not between 1 and 2000 then raise invalid_parameter_value;end if;
 select * into strict m from cb_msg.models where id=(p->>'model')::uuid and revision=(p->>'revision')::int and active and kind='cliente' for share;
 for c in select * from cb_msg.people where kind='cliente' and id in (select jsonb_array_elements_text(p->'ids')::uuid) order by name,id loop
 reason:=null;b:=null;s:=null;
 if coalesce(c.phone,'') !~ '^55[1-9][0-9]{9,10}$' or coalesce(c.email,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' then reason:='Confira telefone e e-mail';
 elsif c.phone=any(phones) then reason:='WhatsApp repetido. Selecione apenas um cadastro por número.';
 else
 phones:=array_append(phones,c.phone);
 begin
 v:=c.vars||cb_msg.extra(c,body||chr(10)||subject);
 b:=cb_msg.render(body,v);s:=cb_msg.render(subject,v);
 if length(b)>2000 or length(s)>200 or s ~ '[[:cntrl:]]' or strpos(b||s,'[faltando ')>0 then reason:='Confira campos, assunto e tamanho';end if;
 exception when invalid_parameter_value then reason:='Variável inativa, vazia ou inválida';end;
 end if;
 bad:=bad or reason is not null;
 rows_data:=rows_data||jsonb_build_array(jsonb_build_object('id',c.id,'name',c.name,'phone',c.phone,'email',c.email,'body',b,'subject',s,'reason',reason));
 end loop;
 n:=jsonb_array_length(rows_data);
 if n=0 or n<>jsonb_array_length(p->'ids') then raise invalid_parameter_value;end if;
 if op='preview' then return jsonb_build_object('rows',rows_data,'snapshot',md5(rows_data::text));end if;
 if bad or p->>'consent' is distinct from 'true' or p->>'snapshot' is distinct from md5(rows_data::text) then raise invalid_parameter_value;end if;
 t:=coalesce((p->>'date')::timestamp at time zone 'America/Sao_Paulo',clock_timestamp());
 if t<now()-interval '1 minute' then raise invalid_parameter_value;end if;
 cid:=(p->>'id')::uuid;
 select full_name into author from public.profiles where id=uid;
 insert into cb_msg.campaigns(id,title,actor,due,model) values(cid,p->>'title',uid,t,m.id);
 insert into cb_msg.queue(customer,client,phone,body,actor,author,due,model,recipient,email,subject,campaign)
 select x.id,x.name,x.phone,x.body,uid,author,t,m.id,x.id,x.email,x.subject,cid
 from jsonb_to_recordset(rows_data) x(id uuid,name text,phone text,body text,email text,subject text);
 return jsonb_build_object('count',n);
end $$;

-- Os últimos resultados independem da página e do filtro do histórico.
do $$
declare f text:=pg_get_functiondef('public.msg_admin(uuid,jsonb)'::regprocedure);
begin
 if strpos(f,'''counts'',')=0 then raise exception 'Versão inesperada de msg_admin';end if;
 execute replace(f,'''counts'',',$recent$
 'recent',(select coalesce(jsonb_agg(x),'[]') from (
   select id,state,detail,client,attempted from cb_msg.queue
   where state in ('sent','failed','unknown','cancelled') and attempted is not null
   order by attempted desc limit 10
 ) x),
 'counts',$recent$);
end $$;
