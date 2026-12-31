alter table cb_msg.bell drop constraint bell_categories_check,
 add constraint bell_categories_check check(categories <@ array['estoque','conferencia','ativacao','reativacao','tarefa','aviso','linhas','mensalidade']);

insert into cb_msg.models(kind,line_event,name,subject,body,active)
select 'equipe',event,'Equipe • Conferir mensalidade • '||audience,'Conferir mensalidade de {{titular}}',
'Olá, {{colaborador_nome}}! Você já conferiu o valor no sistema de cobrança?

🚗 '||description||'
Cadastro: {{titular}}
Competência: {{competencia}}
'||units||': {{quantidade}}
'||price||': {{valor}}
'||amount||': {{total}}
{{pendencia}}

Confira se a inclusão também foi registrada no financeiro. Se já conferiu, marque este aviso como lido no Chip M2M.',true
from (values
 ('monthly_client','Cliente','{{veiculo}} · Placa {{placa}} · Linha {{linha}}','Linhas ativas','Mensal equivalente da linha','Mensal equivalente do cadastro com AirTags'),
 ('monthly_reseller','Revendedor','{{veiculo}} · Placa {{placa}} · Linha {{linha}}','Veículos na competência','Valor dos chips cobrados','Total estimado na competência'),
 ('monthly_entry','Entrada de veículos','{{veiculo}}','Veículos na competência','Subtotal de veículos com mínimo','Total estimado na competência')
) t(event,audience,description,units,price,amount);

create table cb_msg.monthly_checks(
 id bigint generated always as identity primary key, staff uuid not null references public.profiles,
 owner_id uuid not null, chip uuid, movement uuid unique, model uuid not null references cb_msg.models,
 due timestamptz not null default clock_timestamp()+interval '5 minutes',
 result text, notice uuid unique, message uuid unique, check(num_nonnulls(chip,movement)=1)
);
create index monthly_due on cb_msg.monthly_checks(due) where result is null;
create index monthly_chip on cb_msg.monthly_checks(chip) where chip is not null and result is null;
revoke all on cb_msg.monthly_checks from public,anon,authenticated,service_role;

create function cb_msg.monthly_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); holder uuid; line_id uuid; entry_id uuid; event text;
begin
 if tg_table_name='reseller_vehicle_movements' then
   if new.kind<>'entrada' then return new;end if;
   who:=new.created_by; holder:=new.reseller_id;entry_id:=new.id;event:='monthly_entry';
 else
   holder:=coalesce(new.client_id,new.reseller_id);
   if tg_op='UPDATE' and new.client_id is not distinct from old.client_id and new.reseller_id is not distinct from old.reseller_id
   and (new.status='ativo')=(old.status='ativo') then return new; end if;
   update cb_msg.monthly_checks set result='Vínculo alterado' where chip=new.id and result is null;
   if holder is null or new.status<>'ativo' or new.disposed_at is not null then return new; end if;
   if tg_op='UPDATE' and old.status in ('reativacao_solicitada','em_cancelamento','cancelado')
    and holder=coalesce(old.client_id,old.reseller_id) then return new;end if;
   line_id:=new.id;event:=case when new.client_id is not null then 'monthly_client' else 'monthly_reseller' end;
 end if;
 if who is null or not public.is_active_user(who) then return new;end if;
 insert into cb_msg.monthly_checks(staff,owner_id,chip,movement,model)
 select who,holder,line_id,entry_id,id from cb_msg.models where active and kind='equipe' and line_event=event;
 return new;
end $$;
create trigger monthly_capture after insert or update on public.chips for each row execute function cb_msg.monthly_capture();
create trigger monthly_capture after insert on public.reseller_vehicle_movements for each row execute function cb_msg.monthly_capture();

create function cb_msg.monthly_money(cents bigint) returns text language sql immutable as $$
 select case when cents is null then 'Conferir valor' else 'R$ '||replace((cents/100.0)::numeric(20,2)::text,'.',',') end
$$;

create function cb_msg.monthly_run() returns void language plpgsql security definer set search_path='' as $$
declare job cb_msg.monthly_checks; m cb_msg.models; ch public.chips; r public.resellers; entry public.reseller_vehicle_movements;
 p public.profiles; b cb_msg.bell; n int; amount bigint; val bigint; missing int; warning text; title text; body text;
 holder text; vehicle text; period text; v jsonb; notice_id uuid; msg uuid; fees record; sub bigint; chips bigint; services bigint;
begin
 for job in select * from cb_msg.monthly_checks where result is null and due<=now() order by due limit 100 for update skip locked loop
 begin
 select * into m from cb_msg.models where id=job.model and active for share;
 select * into p from public.profiles where id=job.staff and active;
 select * into ch from public.chips where id=job.chip and status='ativo' and coalesce(client_id,reseller_id)=job.owner_id;
 select * into entry from public.reseller_vehicle_movements where id=job.movement and kind='entrada' and reseller_id=job.owner_id;
 if m.id is null or p.id is null or (ch.id is null and entry.id is null) then
 update cb_msg.monthly_checks set result='Inativo ou desvinculado' where id=job.id; continue;end if;
 period:=coalesce(entry.competence,to_char(job.due at time zone 'America/Sao_Paulo','YYYY-MM'));
 vehicle:=coalesce(nullif(ch.vehicle_model,''),'Veículo sem modelo');
 warning:='Confira a quantidade e o total.';msg:=null;
 if m.line_event='monthly_client' then
 select name into strict holder from public.customers where id=job.owner_id and active;
 -- Mesma equivalência anual de customer_summaries, inclusive planos e AirTags.
 with items as (
 select true as sim,coalesce(plan_cents,sale_cents,0) net,coalesce(plan_months,1) months from public.chips
 where client_id=job.owner_id and reseller_id is null and status='ativo'
 union all select false,coalesce(plan_cents,0),plan_months from public.airtags where customer_id=job.owner_id and status='ativa')
 select count(*) filter(where sim),round(sum(net::bigint*(12/months))/12.0),count(*) filter(where net<=0 or months is null) into n,amount,missing from items;
 val:=round(coalesce(ch.plan_cents,ch.sale_cents,0)::numeric/coalesce(ch.plan_months,1));
 if missing>0 then warning:='⚠️ Total parcial. Itens sem valor: '||missing||'.';end if;
 else
 select * into strict r from public.resellers where id=job.owner_id and active;
 holder:=coalesce(r.trade_name,r.legal_name,r.name);
 n:=public.reseller_current_vehicles(r.id,period);
 sub:=greatest(public.reseller_vehicles_raw(n,r.band_cents,r.pricing_mode,r.vehicle_unit_cents),r.minimum_cents);
 chips:=public.reseller_billed_chips(r.id)::bigint*r.chip_unit_cents;
 select coalesce(sum(quantity::bigint*unit_cents),0) into services from public.reseller_charges where reseller_id=r.id and active;
 select * into fees from public.reseller_fees(r.id,period);
 amount:=sub+chips+services+fees.cancel+fees.resume;
 val:=chips;
 if entry.id is not null then vehicle:='Entrada de veículos: '||entry.quantity;val:=sub;
 else warning:='Confira também a entrada de veículos. Vincular um chip não altera a contagem de veículos.';end if;
 end if;
 v:=jsonb_build_object('titular',holder,'colaborador_nome',p.full_name,'veiculo',vehicle,'placa',coalesce(nullif(ch.vehicle_plate,''),'não informada'),
 'linha',coalesce(nullif(ch.msisdn,''),ch.iccid,'não informada'),'competencia',period,'quantidade',n,'valor',cb_msg.monthly_money(val),
 'total',cb_msg.monthly_money(amount),'pendencia',warning);
 title:=cb_msg.render(m.subject,v); body:=cb_msg.render(m.body,v);
 if length(body)>2000 or length(title)>200 or title~'[[:cntrl:]]' then raise invalid_parameter_value;end if;
 insert into public.admin_notices(title,body,scope,target_user,channels,created_by,href,private_notice,notify_after)
 values(title,body,'um',p.id,array['web','push'],p.id,'/painel',true,now()) returning id into notice_id;
 insert into public.admin_notice_reads(notice_id,user_id) values(notice_id,p.id);
 perform public.notify_ping('aviso_admin',p.id,'Conferir mensalidade','Abra o aviso privado no painel para conferir o cadastro.','/painel');
 select * into b from cb_msg.bell where staff=p.id and 'mensalidade'=any(categories) and public.is_active_admin(actor);
 if b.staff is not null and btrim(p.email) ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$' then
 insert into cb_msg.queue(client,phone,body,actor,author,due,model,recipient,email,subject)
 values(p.full_name,b.phone,body,b.actor,(select full_name from public.profiles where id=b.actor),now(),m.id,p.id,btrim(p.email),title) returning id into msg;
 end if;
 update cb_msg.monthly_checks set result=case when msg is null then 'Painel' else 'Painel e fila' end,notice=notice_id,message=msg where id=job.id;
 exception when others then
 update cb_msg.monthly_checks set result='Erro '||sqlstate where id=job.id;
 end;
 end loop;
end $$;
revoke all on function cb_msg.monthly_capture(),cb_msg.monthly_run(),cb_msg.monthly_money(bigint) from public,anon,authenticated,service_role;

-- Evita que a categoria geral de avisos duplique o envio individual.
do $$
declare f text:=pg_get_functiondef('cb_msg.bell_items(uuid,text[])'::regprocedure);
begin
 if strpos(f,'from jsonb_array_elements(notices) n')=0 then raise exception 'Confira bell_items';end if;
 execute replace(f,'from jsonb_array_elements(notices) n',
 'from jsonb_array_elements(notices) n where not exists(select from cb_msg.monthly_checks mc where mc.notice=(n->>''id'')::uuid)');
 f:=pg_get_functiondef('cb_msg.finish(cb_msg.queue)'::regprocedure);
 if strpos(f,'if q.team_chip is not null')=0 then raise exception 'Confira finish';end if;
 execute replace(f,'if q.team_chip is not null',$guard$
 if exists(select from cb_msg.monthly_checks where message=q.id) and not exists(
 select from cb_msg.monthly_checks mc join cb_msg.bell b on b.staff=mc.staff
 where mc.message=q.id and b.staff=q.recipient and b.phone=q.phone and 'mensalidade'=any(b.categories)
 and public.is_active_admin(b.actor)
 and (mc.chip is null or exists(select from public.chips c1 where c1.id=mc.chip and c1.status='ativo' and coalesce(c1.client_id,c1.reseller_id)=mc.owner_id))
 ) then
 update cb_msg.queue set state='cancelled',detail='Inscrição ou vínculo alterado' where id=q.id;
 return;end if;
 if q.team_chip is not null$guard$);
end $$;
create function cb_msg.monthly_disable() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update cb_msg.monthly_checks set result='Modelo desativado' where model=new.id and result is null;
 return new;
end $$;
revoke all on function cb_msg.monthly_disable() from public,anon,authenticated,service_role;
create trigger monthly_disable after update of active on cb_msg.models for each row
 when (old.active and not new.active and new.line_event like 'monthly_%') execute function cb_msg.monthly_disable();
select cron.schedule('carblock_conferencia_mensal','* * * * *','select cb_msg.monthly_run()');
