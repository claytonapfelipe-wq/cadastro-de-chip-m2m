alter table public.chips
  add column tracker_model varchar(120),
  add column installation_date date,
  add column installation_technician varchar(120);

-- Include the installation in the very same update and audit snapshots as the link.
create function public.apply_tracker_installation() returns trigger
language plpgsql set search_path=public as $$
declare info jsonb := nullif(current_setting('app.tracker_installation',true),'')::jsonb;
begin
  if info->>'chip' = new.id::text and info->>'customer' = new.client_id::text then
    new.tracker_model := nullif(trim(info->>'model'),'');
    new.installation_date := (info->>'date')::date;
    new.installation_technician := nullif(trim(info->>'technician'),'');
  elsif new.client_id is distinct from old.client_id or new.imei is distinct from old.imei then
    new.tracker_model := null;
    new.installation_date := null;
    new.installation_technician := null;
  end if;
  return new;
end $$;
create trigger aa_tracker_installation before update on public.chips
for each row execute function public.apply_tracker_installation();

create function public.assign_with_installation(
  p_chip uuid, p_revision integer, p_expected_customer uuid, p_customer uuid,
  p_model text, p_plate text, p_confirm boolean, p_imei text default null,
  p_sale_cents integer default null, p_mode text default null, p_months integer default null,
  p_start date default null, p_due date default null, p_tracker_model text default null,
  p_installation_date date default null, p_technician text default null
) returns void language plpgsql security invoker set search_path=public as $$
begin
  if p_customer is null or length(p_tracker_model)>120 or length(p_technician)>120 then
    raise exception 'Confira os dados da instalação.' using errcode='22023';
  end if;
  perform set_config('app.tracker_installation',jsonb_build_object(
    'chip',p_chip,'customer',p_customer,'model',p_tracker_model,
    'date',p_installation_date,'technician',p_technician)::text,true);
  if p_mode is null then
    perform public.assign_chip(p_chip,p_revision,p_expected_customer,p_customer,p_model,p_plate,p_confirm,p_imei,p_sale_cents);
  else
    perform public.assign_service_plan(p_mode,p_months,p_start,p_due,p_chip,p_revision,p_expected_customer,p_customer,p_model,p_plate,p_confirm,p_imei,p_sale_cents);
  end if;
  perform set_config('app.tracker_installation','',true);
end $$;
revoke all on function public.assign_with_installation(uuid,integer,uuid,uuid,text,text,boolean,text,integer,text,integer,date,date,text,date,text) from public,anon;
grant execute on function public.assign_with_installation(uuid,integer,uuid,uuid,text,text,boolean,text,integer,text,integer,date,date,text,date,text) to authenticated;
