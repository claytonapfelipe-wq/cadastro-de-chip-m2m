-- Owner-authorized maintenance only, inside one transaction. No customer data in Git.
-- Supply session-local batch.mail, batch.due, batch.new_line, batch.replace_imei,
-- temp batch(n,label,imei,model,line,serial) and taglist(serial), with unique identifiers.
do $$
declare
 actor uuid;
 client uuid;
 due date:=current_setting('batch.due')::date;
 today date:=(now() at time zone 'America/Sao_Paulo')::date;
 b record;
 c public.chips;
 t public.airtags;
begin
 select id into strict actor from public.profiles where public.is_active_admin(id);
 select id into strict client from public.customers where lower(trim(email))=current_setting('batch.mail') and active for update;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 if due<today or (select count(*) from batch)<>17 or (select count(*) from taglist)<>13 then raise exception 'Confira o lote'; end if;
 for b in select * from batch order by n loop
   if b.line=current_setting('batch.new_line') and not exists(select from public.chips where msisdn=b.line or iccid=b.serial) then
     perform public.save_chip(jsonb_build_object('msisdn',b.line,'iccid',b.serial,
       'supplier_id',(select id from public.suppliers where company_name='Meta Telecon' and active),
       'carrier_id',(select id from public.carriers where name='Vivo' and active)));
   end if;
   select * into strict c from public.chips where iccid=b.serial and msisdn=b.line for update;
   if c.client_id is not null or c.reseller_id is not null or c.status not in ('ativo','aguardando_ativacao')
      or c.vehicle_plate is not null or c.plan_customer is not null or c.vehicle_model is not null
      or (c.imei is not null and c.imei<>b.imei and c.imei<>current_setting('batch.replace_imei'))
      or exists(select from public.chips where id<>c.id and (msisdn=b.line or iccid=b.serial or
         (imei=b.imei and (status<>'cancelado' or client_id is not null or reseller_id is not null)))) then
     raise exception 'Conflito no item %',b.n;
   end if;
   perform public.assign_with_installation(c.id,c.revision,null,client,b.label,null,true,b.imei,3000,
     null,null,null,null,coalesce(b.model,c.tracker_model),c.installation_date,c.installation_technician);
   -- Monthly service is known. Ownership of the equipment is still unconfirmed.
   perform set_config('app.chip_action','chip_editado',true);
   update public.chips set plan_customer=client,plan_months=1,plan_start=today,plan_due=due,plan_cents=3000
     where id=c.id and client_id=client and status='ativo' and sale_cents=3000 and imei=b.imei
     and activation_date=coalesce(c.activation_date,today) and cost_cents is not distinct from c.cost_cents;
   if not found then raise exception 'Confira o vínculo %', b.n; end if;
 end loop;
 for b in select * from taglist order by serial loop
   select * into t from public.airtags where serial=b.serial and status<>'excluida' for update;
   if found then
     if t.customer_id is distinct from client or t.status<>'ativa' or t.plan_cents<>990 or t.plan_months<>1 or t.plan_due<>due then
       raise exception 'AirTag divergente';
     end if;
   else
     insert into public.airtags(name,serial,status,customer_id,plan_cents,plan_months,plan_due)
     values('AirTag '||b.serial,b.serial,'ativa',client,990,1,due) returning * into t;
     insert into public.audit_log(actor_id,action,entity_type,entity_id,after_data)
     values(actor,'airtag_create','airtag',t.id,to_jsonb(t)||'{"source":"owner_batch"}'::jsonb);
   end if;
 end loop;
end $$;
