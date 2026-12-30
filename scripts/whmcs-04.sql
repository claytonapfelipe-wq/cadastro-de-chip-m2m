-- Owner-authorized one-time import. Caller supplies pg_temp.lote and transaction.
-- Keep missing/aggregate prices pending. Never create a current holder for a closed service.
lock table public.chips,public.customers,public.airtags,public.resellers in share row exclusive mode;
create schema recovery_whmcs04;
revoke all on schema recovery_whmcs04 from public,anon,authenticated,service_role;
create table recovery_whmcs04.chips as select c.* from public.chips c join pg_temp.lote b on b.sid=c.id;
revoke all on recovery_whmcs04.chips from public,anon,authenticated,service_role;
create function pg_temp.whmcs04() returns void language plpgsql as $$
declare actor uuid; b record; c public.chips; a public.chips; cu public.customers; info jsonb;
begin
 select id into strict actor from public.profiles where public.is_active_admin(id);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 if (select count(distinct sid) from pg_temp.lote)<>955 or
    (select count(*) from pg_temp.lote where hist)<>15 or
    (select count(amount) from pg_temp.lote)<>88 then raise exception 'Lote divergente'; end if;
 for b in select * from pg_temp.lote order by sid loop
  select * into strict cu from public.customers where id=b.cid and regexp_replace(document,'[^0-9]','','g')=b.doc and (active or b.hist) for update;
  select * into strict c from public.chips where iccid=b.ic or msisdn=b.ln for update;
  if (c.id,c.revision,c.iccid,c.msisdn) is distinct from (b.sid,b.rev,b.ic,b.ln)
   or c.client_id is not null or c.reseller_id is not null
   or c.status::text<>(case when b.hist then 'cancelado' else 'ativo' end)
   or exists(select from public.resellers where regexp_replace(document,'[^0-9]','','g')=b.doc)
   then raise exception 'Revisar titular'; end if;
  info:=jsonb_build_object('origem','Importação assistida WHMCS 04','linha',c.msisdn,'iccid',c.iccid,'situação',c.status,'cliente',cu.name,'IMEI WHMCS',b.imei,'placa WHMCS',b.plate);
  if b.hist then
   info:=info||jsonb_build_object('cancelamento',c.cancellation_effective_at,'vínculo','Histórico sem cobrança','cliente_id',cu.id);
   perform public.customer_event(cu.id,c.id,'Linha cancelada • WHMCS 04',null,info);
   insert into public.chip_history(chip_id,action,previous_status,new_status,actor_id,actor_name,before_data,after_data)
    select c.id,'Titular anterior • WHMCS 04',c.status,c.status,actor,full_name||' (@'||username||')',null,info from public.profiles where id=actor;
   continue;
  end if;
  if c.plan_cents is not null or coalesce(c.sale_cents,0)<>0 or c.operational_review is not null
    or c.tracker_mode is not null or c.plan_due is not null or c.gross_cents is not null
    or (b.imei is not null and c.imei is not null and b.imei<>c.imei)
    or exists(select from public.chips where id<>c.id and (imei=b.imei or vehicle_plate=b.plate))
    then raise exception 'Dados manuais ou equipamento conflitante'; end if;
  if b.amount is not null then
   if b.due is null or b.due<current_date or b.amount<=0 or b.months not in (1,3,6,12)
    or exists(select from public.chips where client_id=cu.id)
    or exists(select from public.airtags where customer_id=cu.id) then raise exception 'Revisar plano';end if;
   perform public.assign_with_installation(c.id,c.revision,null,cu.id,coalesce(c.vehicle_model,b.vehicle),coalesce(c.vehicle_plate,b.plate),true,coalesce(c.imei,b.imei),b.amount,'pendente',b.months,c.activation_date,b.due,coalesce(c.tracker_model,b.model),c.installation_date,c.installation_technician);
  else
   perform set_config('app.chip_action','chip_vinculado',true);
   perform set_config('app.holder_reason','Importação assistida WHMCS 04 • preço a conferir',true);
   perform set_config('app.tracker_installation',jsonb_build_object('chip',c.id,'customer',cu.id,'model',coalesce(c.tracker_model,b.model),'date',c.installation_date,'technician',c.installation_technician)::text,true);
   update public.chips set client_id=cu.id,imei=coalesce(c.imei,b.imei),vehicle_plate=coalesce(c.vehicle_plate,b.plate),
    vehicle_model=coalesce(c.vehicle_model,b.vehicle) where id=c.id and revision=b.rev;
   perform set_config('app.tracker_installation','',true);
   perform set_config('app.holder_reason','',true);
  end if;
  select * into strict a from public.chips where id=c.id;
  if (a.client_id,a.status,a.iccid,a.msisdn,a.imei,a.cost_cents,a.activation_date,a.plan_cents,a.plan_months,a.plan_due,coalesce(a.sale_cents,0),a.installation_date,a.installation_technician)
   is distinct from (cu.id,c.status,c.iccid,c.msisdn,coalesce(c.imei,b.imei),c.cost_cents,c.activation_date,b.amount,b.months,b.due,coalesce(round(b.amount::numeric/b.months)::int,0),c.installation_date,c.installation_technician)
   then raise exception 'Divergência após vínculo'; end if;
  perform public.customer_event(cu.id,c.id,'Vínculo • WHMCS 04',to_jsonb(c),to_jsonb(a)||info||jsonb_build_object('preço a conferir',b.amount is null));
 end loop;
end $$;
select pg_temp.whmcs04();
drop function pg_temp.whmcs04();
