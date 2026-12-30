-- Run only inside an owner-authorized transaction with a temporary pilot table.
-- No personal data in Git. Mark the automated batch separately in customer history.
do $$
declare actor uuid; b record; c public.chips; cu public.customers; a public.chips;
begin
 if current_setting('batch.whmcs',true) is distinct from '02' then raise exception 'Esperado lote 02';end if;
 select id into strict actor from public.profiles where public.is_active_admin(id);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 if (select count(*) from pg_temp.pilot)<>10 then raise exception 'Lote incompleto';end if;
 for b in select * from pg_temp.pilot order by serial loop
  select * into strict c from public.chips where iccid=b.serial or msisdn=b.line or imei=b.tracker for update;
  select * into strict cu from public.customers where id=b.owner_id and active and regexp_replace(document,'[^0-9]','','g')=b.doc for update;
  if c.tracker_model is not null or c.vehicle_model is not null or c.installation_date is not null or c.installation_technician is not null or c.client_id is not null or c.reseller_id is not null or c.status<>'ativo'
    or c.iccid is distinct from b.serial or c.msisdn is distinct from b.line or c.imei is distinct from b.tracker
    or c.activation_date is distinct from b.started or c.cost_cents is distinct from b.cost
    or c.tracker_mode is not null or c.plan_cents is not null or c.operational_review is not null
    or coalesce(c.sale_cents,0) not in (0,3500) or b.due<current_date
    or nullif(c.vehicle_plate,'') is not null and c.vehicle_plate<>b.plate
    or exists(select from public.chips where client_id=cu.id or vehicle_plate=b.plate and id<>c.id)
    or exists(select from public.airtags where customer_id=cu.id)
    or exists(select from public.resellers where regexp_replace(document,'[^0-9]','','g')=b.doc)
    then raise exception 'Conflito no lote'; end if;
  perform public.assign_with_installation(c.id,c.revision,null,cu.id,coalesce(nullif(c.vehicle_model,''),b.vehicle),b.plate,true,c.imei,3500,'pendente',1,c.activation_date,b.due,coalesce(nullif(c.tracker_model,''),b.model),c.installation_date,c.installation_technician);
  select * into strict a from public.chips where id=c.id;
  if (a.status,a.client_id,a.iccid,a.msisdn,a.imei,a.vehicle_plate,a.cost_cents,a.tracker_mode,a.plan_cents,a.sale_cents,a.plan_months,a.plan_due,a.activation_date)
    is distinct from (c.status,cu.id,c.iccid,c.msisdn,c.imei,b.plate,c.cost_cents,null::text,3500,3500,1,b.due,c.activation_date)
    then raise exception 'Divergência no lote'; end if;
  perform public.customer_event(cu.id,c.id,'lote_whmcs_02',null,jsonb_build_object('origem','Importação assistida WHMCS • lote 02 de 10 clientes','modalidade','Conferir propriedade','linha',c.msisdn));
 end loop;
 if (public.list_customers('{"status":"modalidade"}')->>'total')::int<10 or (public.clientes_resumo()->>'pending_modes')::int<10 then raise exception 'Verifique os alertas';end if;
end $$;
