create table cb_msg.campaigns(
 id uuid primary key, title text not null check(length(btrim(title)) between 1 and 100),
 actor uuid not null references public.profiles, created timestamptz not null default now(),
 due timestamptz not null, model uuid not null references cb_msg.models,
 consent_at timestamptz not null default now()
);
alter table cb_msg.queue add column campaign uuid references cb_msg.campaigns;
create unique index campaign_phone on cb_msg.queue(campaign,phone) where campaign is not null;
alter table cb_msg.settings add column last_sample timestamptz;
create or replace procedure cb_msg.tick() language plpgsql as $$
declare q cb_msg.queue; cfg cb_msg.settings;
begin
 update cb_msg.queue set state='unknown',detail='Processamento interrompido. Confira os canais.' where state='sending' and attempted<now()-interval '10 minutes';
 if not cb_msg.ready(clock_timestamp()) then return; end if;
 select * into cfg from cb_msg.settings for update;
 if cfg.last_sample>clock_timestamp()-make_interval(mins=>cfg.gap) or exists(select from cb_msg.queue where attempted>clock_timestamp()-make_interval(mins=>cfg.gap) or state='sending') then return; end if;
 perform cb_msg.daily();
 select * into q from cb_msg.queue where state='pending' and exists(select from cb_msg.models m where m.id=model and m.active) and due<=clock_timestamp() order by due,created,id limit 1 for update skip locked;
 if not found then return; end if;
 update cb_msg.queue set state='sending',attempted=clock_timestamp() where id=q.id;
 commit;
 perform cb_msg.finish(q);
end $$;

create function public.msg_campaign(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op text:=p->>'op'; dest text:=p->>'phone'; body text:=p->>'body'; subject text:=p->>'subject';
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
 if dest is null or dest !~ '^55[1-9][0-9]{9,10}$' or p->>'consent' is distinct from 'true' or body ~ '[{}]' or strpos(body,'[faltando ')>0 then raise invalid_parameter_value;end if;
 select * into cfg from cb_msg.settings for update;
 perform pg_advisory_xact_lock(hashtext('carblock_wa_test'));
 if cfg.last_sample>clock_timestamp()-interval '5 minutes'
 or exists(select from public.audit_log where entity_type='whatsapp' and action='test_start' and created_at>clock_timestamp()-interval '5 minutes')
 or exists(select from cb_msg.queue where state='sending' or attempted>clock_timestamp()-make_interval(mins=>cfg.gap))
 then return '{"state":"wait"}';end if;
 update cb_msg.settings set last_sample=clock_timestamp();
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'test_start','whatsapp',uid,jsonb_build_object('final',right(dest,4),'origem','mensageria'));
 res:=cb_msg.wapi('send',dest,body);
 insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data) values(uid,'amostra_whatsapp','whatsapp',uid,jsonb_build_object('final',right(dest,4),'resultado',res->>'state'));
 return jsonb_build_object('state',res->>'state');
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
revoke all on function public.msg_campaign(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_campaign(uuid,jsonb) to service_role;
