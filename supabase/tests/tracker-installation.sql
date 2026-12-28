begin;
create temp table trial_link(id uuid,client_id uuid,imei text,tracker_model text,installation_date date,installation_technician text);
create trigger trial_install before update on trial_link for each row execute function public.apply_tracker_installation();
do $$
declare chip uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid();
begin
 insert into trial_link values(chip,null,'000',null,null,null);
 perform set_config('app.tracker_installation',jsonb_build_object('chip',chip,'customer',customer,'model','J16','date','2021-02-09','technician','Teste')::text,true);
 update trial_link set client_id=customer;
 if not exists(select from trial_link where tracker_model='J16' and installation_date=date '2021-02-09' and installation_technician='Teste') then raise exception 'Erro ao registrar instalação'; end if;
 perform set_config('app.tracker_installation',jsonb_build_object('chip',chip,'customer',customer,'model','J16')::text,true);
 update trial_link set client_id=customer;
 if not exists(select from trial_link where tracker_model='J16' and installation_date is null and installation_technician is null) then raise exception 'Erro ao limpar dados opcionais'; end if;
 perform set_config('app.tracker_installation','',true);
 update trial_link set client_id=gen_random_uuid();
 if exists(select from trial_link where tracker_model is not null) then raise exception 'Transferência indevida'; end if;
end $$;
rollback;
