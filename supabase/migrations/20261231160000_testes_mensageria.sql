-- Reconhecer as respostas da ponte de e-mail, inclusive em português.
create function cb_msg.mail_result(code int,content text) returns text language plpgsql immutable as $$
declare j jsonb;
begin
 if code>=400 then return 'erro HTTP '||code;end if;
 j:=content::jsonb;
 if j->>'enviado'='false' or j->>'ok'='false' or j->>'success'='false' or coalesce(j->>'erro',j->>'error','') not in ('','false') then return 'recusado';end if;
 if code between 200 and 299 and coalesce(j->>'enviado',j->>'ok',j->>'success')='true' then return 'aceito';end if;
 return 'a conferir';
exception when others then return 'a conferir';end $$;
create function cb_msg.send_email(q cb_msg.queue,manual boolean) returns text language plpgsql as $$
declare cfg jsonb; pwd text; secret text; r extensions.http_response; url constant text:='https://zebkdaihkkcjikndaduo.supabase.co/functions/v1/send-email';
begin
 select value into cfg from public.app_settings where key='smtp';
 select decrypted_secret into pwd from vault.decrypted_secrets where name='carblock_smtp_pass';
 select decrypted_secret into secret from vault.decrypted_secrets where name='carblock_email_bridge_secret';
 if cfg->>'bridge_url' is distinct from url or pwd is null or secret is null or q.subject ~ '[[:cntrl:]]' then return 'configuração inválida';end if;
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','20000');
 if not manual and not cb_msg.allowed(clock_timestamp()) then return 'fora do horário';end if;
 select * into r from extensions.http(('POST',url,array[extensions.http_header('x-carblock-secret',secret)],'application/json',
 (jsonb_build_object('host',cfg->>'host','port',coalesce((cfg->>'port')::int,465),'secure',coalesce((cfg->>'secure')::boolean,true),
 'user',cfg->>'user','pass',pwd,'from',coalesce(nullif(cfg->>'from_name',''),'CarBlock Rastreadores')||' <'||coalesce(nullif(cfg->>'from',''),cfg->>'user')||'>',
 'to',q.email,'subject',q.subject,'text',q.body))::text)::extensions.http_request);
 return cb_msg.mail_result(r.status,r.content);
exception when others then return 'a conferir';end $$;
create or replace function cb_msg.email(q cb_msg.queue) returns text language sql as $$
 select cb_msg.send_email(q,false)
$$;
revoke all on function cb_msg.send_email(cb_msg.queue,boolean),cb_msg.mail_result(int,text) from public,anon,authenticated,service_role;
create or replace function public.carblock_wa_log(actor uuid, event_name text, destination text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_admin(actor),false) then raise insufficient_privilege; end if;
 if event_name not in ('connect_start','test_start','test_accepted','test_refused','test_unknown','verified','verification_failed')
   or destination !~ '^[0-9]{4}$' then raise invalid_parameter_value; end if;
 if event_name='test_start' then
  perform pg_advisory_xact_lock(hashtext('carblock_wa_test'));
  if exists(select from public.audit_log
   where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
  then return false; end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
 values(actor,event_name,'whatsapp',actor,jsonb_build_object('final',destination));
 return true;
end $$;
create or replace function public.wa_config_v2(actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg jsonb; flags jsonb;
begin
 cfg:=public.carblock_wa_config(actor);
 if cb_msg.wa_provider()<>'wapi' then return cfg; end if;
 select jsonb_object_agg(name,case when name in ('CARBLOCK_WAPI_INSTANCE','CARBLOCK_WAPI_TOKEN')
 then case when length(btrim(decrypted_secret))>0 then 'configured' else '' end else btrim(decrypted_secret) end)
 into flags from vault.decrypted_secrets where name in ('CARBLOCK_WAPI_INSTANCE','CARBLOCK_WAPI_TOKEN','CARBLOCK_WA_TEST_NUMBER','CARBLOCK_WA_NUMBER');
 return cfg||jsonb_build_object('open',true,'credentials',coalesce(flags,'{}'::jsonb)||jsonb_build_object('CARBLOCK_WA_PROVIDER','wapi'));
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
 sample.email:=nullif(btrim(p->>'email'),'');
 if sample.email is not null and (length(sample.email)>254 or sample.email !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$') then raise invalid_parameter_value;end if;
 if dest is null or dest !~ '^55[1-9][0-9]{9,10}$' or p->>'consent' is distinct from 'true' or body ~ '[{}]' or strpos(body,'[faltando ')>0 then raise invalid_parameter_value;end if;
 select * into cfg from cb_msg.settings for update;
 perform pg_advisory_xact_lock(hashtext('carblock_wa_test'));
 if cfg.last_sample>clock_timestamp()-interval '5 minutes'
 or exists(select from public.audit_log where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
 or exists(select from cb_msg.queue where state='sending' or attempted>clock_timestamp()-make_interval(mins=>cfg.gap))
 then return '{"state":"wait"}';end if;
 update cb_msg.settings set last_sample=clock_timestamp() where singleton is true;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'test_start','whatsapp',uid,jsonb_build_object('final',right(dest,4),'origem','mensageria'));
 res:=cb_msg.wapi('send',dest,body);
 if sample.email is not null then
  sample.body:=body;
  sample.subject:='CarBlock — teste de mensageria';
  mail_state:=cb_msg.send_email(sample,true);
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'amostra_whatsapp','whatsapp',uid,jsonb_build_object('final',right(dest,4),'resultado',res->>'state','email',mail_state,'referencia',res->>'ref'));
 return jsonb_build_object('state',res->>'state','mail',mail_state);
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

-- As consultas de testes SMTP devem refletir o conteúdo da resposta.
create or replace function public.smtp_test_result(p_request bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare v record; outcome text;
begin
 if auth.uid() is null or not coalesce(public.is_active_admin(auth.uid()),false) then raise insufficient_privilege;end if;
 select status_code,content into v from net._http_response where id=p_request;
 if not found then return jsonb_build_object('estado','aguardando');end if;
 outcome:=cb_msg.mail_result(v.status_code,v.content);
 return jsonb_build_object('estado',case outcome when 'aceito' then 'enviado' when 'a conferir' then 'incerto' else 'falhou' end,'codigo',v.status_code,'resposta',outcome);
end $$;
