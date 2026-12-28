-- Owner maintenance in a transaction, using the verified temp batch from link-portable-batch.
do $$
declare
 actor uuid;
 client uuid;
 affected integer;
begin
 select id into strict actor from public.profiles where public.is_active_admin(id);
 select id into strict client from public.customers where lower(trim(email))=current_setting('batch.mail') and active;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 perform set_config('app.chip_action','chip_editado',true);
 update public.chips c set tracker_model=current_setting('batch.correct_model')
 from batch b where c.client_id=client and c.status='ativo' and c.iccid=b.serial
 and c.msisdn=b.line and c.imei=b.imei and c.tracker_model is not distinct from b.model;
 get diagnostics affected=row_count;
 if affected<>17 then raise exception 'Verifique os 17 equipamentos antes de prosseguir'; end if;
end $$;
