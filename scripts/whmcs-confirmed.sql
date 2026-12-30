-- Run only inside an owner-authorized transaction with a temporary pilot table.
-- No personal data in Git. Mark the automated batch separately in customer history.
create schema recovery_4fe8f74;
revoke all on schema recovery_4fe8f74 from public,anon,authenticated,service_role;
create table recovery_4fe8f74.chips as select * from public.chips;
create table recovery_4fe8f74.customers as select * from public.customers;
create table recovery_4fe8f74.airtags as select * from public.airtags;
revoke all on all tables in schema recovery_4fe8f74 from public,anon,authenticated,service_role;
do $$
declare actor uuid; b record; c public.chips; cu public.customers; a public.chips;
begin
 select id into strict actor from public.profiles where public.is_active_admin(id);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 if (select count(*) from pg_temp.pilot)<>136 or (select count(*) from pg_temp.pilot where months=0)<>1 then raise exception 'Lote incompleto';end if;
 for b in select * from pg_temp.pilot order by months=0,serial loop
  select * into strict c from public.chips where iccid=b.serial or msisdn=b.line or imei=b.tracker for update;
  if (c.revision,c.iccid,c.msisdn,c.imei,c.activation_date,c.cost_cents) is distinct from (b.rev,b.serial,b.line,b.tracker,b.started,b.cost)
   or c.client_id is not null or c.reseller_id is not null or c.status<>'ativo' or c.operational_review is not null or coalesce(c.sale_cents,0)<>0
   or b.amount is null or b.amount<=0 or b.cost is null or b.cost<=0 then raise exception 'Linha alterada';end if;
  if b.months=0 then
   perform 1 from public.resellers where id=b.owner_id and active and chip_unit_cents=b.amount and regexp_replace(document,'[^0-9]','','g')=b.doc for update;
   if not found then raise exception 'Revisar contrato';end if;
   perform public.set_reseller_chips(b.owner_id,array[c.id],true);
   if not exists(select from public.chips where id=c.id and reseller_id=b.owner_id and client_id is null and cost_cents=b.cost and status='ativo') then raise exception 'Revenda divergente';end if;
   insert into public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
   values(actor,'whmcs_revenda_03','chip',c.id,to_jsonb(c),jsonb_build_object('reseller_id',b.owner_id,'tarifa',b.amount,'origem','Importação assistida WHMCS'));
   continue;
  end if;
  select * into strict cu from public.customers where id=b.owner_id and active and regexp_replace(document,'[^0-9]','','g')=b.doc for update;
  if c.tracker_model is not null or c.vehicle_model is not null or c.installation_date is not null or c.installation_technician is not null or c.client_id is not null or c.reseller_id is not null or c.status<>'ativo'
    or c.iccid is distinct from b.serial or c.msisdn is distinct from b.line or c.imei is distinct from b.tracker
    or c.activation_date is distinct from b.started or c.cost_cents is distinct from b.cost
    or c.tracker_mode is not null or c.plan_cents is not null or c.operational_review is not null
    or coalesce(c.sale_cents,0) <>0 or b.due is null or b.due<current_date or b.plate is null
    or nullif(c.vehicle_plate,'') is not null and c.vehicle_plate<>b.plate
    or exists(select from public.chips where client_id=cu.id or vehicle_plate=b.plate and id<>c.id)
    or exists(select from public.airtags where customer_id=cu.id)
    or exists(select from public.resellers where regexp_replace(document,'[^0-9]','','g')=b.doc)
    then raise exception 'Conflito no lote'; end if;
  perform public.assign_with_installation(c.id,c.revision,null,cu.id,coalesce(nullif(c.vehicle_model,''),b.vehicle),b.plate,true,c.imei,b.amount,'pendente',b.months,c.activation_date,b.due,coalesce(nullif(c.tracker_model,''),b.model),c.installation_date,c.installation_technician);
  select * into strict a from public.chips where id=c.id;
  if (a.status,a.client_id,a.iccid,a.msisdn,a.imei,a.vehicle_plate,a.cost_cents,a.tracker_mode,a.plan_cents,a.sale_cents,a.plan_months,a.plan_due,a.activation_date)
    is distinct from (c.status,cu.id,c.iccid,c.msisdn,c.imei,b.plate,c.cost_cents,null::text,b.amount,round(b.amount::numeric/b.months)::int,b.months,b.due,c.activation_date)
    then raise exception 'Divergência no lote'; end if;
  perform public.customer_event(cu.id,c.id,'lote_whmcs_03',null,jsonb_build_object('origem','Importação assistida WHMCS • lote 03','modalidade','Conferir propriedade','linha',c.msisdn));
 end loop;
 if (select count(*) from public.customer_history where action='lote_whmcs_03')<>135 then raise exception 'Verificar histórico';end if;
 if exists(select from recovery_4fe8f74.chips b0 join public.chips cur using(id) where b0.revision<>cur.revision and not exists(select from pg_temp.pilot p where p.serial=cur.iccid)) then raise exception 'Alteração fora do lote';end if;
end $$;
