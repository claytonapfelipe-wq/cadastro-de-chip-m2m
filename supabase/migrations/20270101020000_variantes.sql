insert into cb_fleet.catalog(model,tech) values ('M16','4G'),('J14','2G')
 on conflict(key) do update set tech=excluded.tech;
alter table cb_fleet.catalog
 add column ref uuid default gen_random_uuid() not null unique,
 add column parent uuid references cb_fleet.catalog(ref),
 add column aliases text[] not null default '{}',
 add column revision int not null default 1;
create or replace view cb_fleet.inventory as
select x.*,coalesce(t.tech,'Revisar') tech from (
 select id,client_id customer,reseller_id reseller,tracker_model model,imei,vehicle_plate plate,vehicle_model vehicle
 from public.chips where status='ativo' and disposed_at is null
 union all
 select l.id,l.customer,null,l.model,l.imei,l.plate,l.vehicle from cb_fleet.lines l
 join public.customers c on c.id=l.customer and c.active where discarded is null
) x left join cb_fleet.catalog t on t.key=cb_fleet.key(x.model) or cb_fleet.key(x.model)=any(t.aliases);

alter function public.fleet(uuid,jsonb) set schema cb_fleet;
revoke all on function cb_fleet.fleet(uuid,jsonb) from service_role;
create function public.fleet(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 previous cb_fleet.catalog;
 saved cb_fleet.catalog;
 base uuid:=(p->>'parent')::uuid;
 target_id uuid:=(p->>'ref')::uuid;
 label text:=trim(p->>'model');
 k text:=cb_fleet.key(label);
begin
 if p->>'op' not in ('model','createModel','editModel') then
   return cb_fleet.fleet(uid,p);
 end if;
 if uid is null or not coalesce(public.is_active_admin(uid),false) or not coalesce(public.is_active_user(uid),false) then raise insufficient_privilege;end if;
 lock table cb_fleet.catalog in share row exclusive mode;
 if p->>'op'='model' then
   select ref,parent into target_id,base from cb_fleet.catalog where key=k;
 elsif p->>'op'='createModel' then
   target_id:=null;
 elsif target_id is null then raise invalid_parameter_value;
 end if;
 if exists(select from cb_fleet.catalog where ref is distinct from target_id and (key=k or k=any(aliases))) then
   raise unique_violation;
 end if;
 if base is not null and (base=target_id or not exists(select from cb_fleet.catalog where ref=base and parent is null)
   or exists(select from cb_fleet.catalog where parent=target_id)) then raise invalid_parameter_value;end if;
 if target_id is null then
   insert into cb_fleet.catalog(model,tech,parent) values(label,p->>'tech',base) returning * into saved;
 else
   select * into strict previous from cb_fleet.catalog where ref=target_id;
   if p->>'op'='editModel' and previous.revision is distinct from (p->>'revision')::int then raise serialization_failure;end if;
   update cb_fleet.catalog set model=label,tech=p->>'tech',parent=base,revision=revision+1,
    aliases=array_remove(aliases||array[key],k)
   where ref=target_id returning * into saved;
 end if;
 insert into cb_fleet.events(actor,op,target,snapshot) values(uid,p->>'op',saved.ref,jsonb_build_object('before',previous,'after',saved));
 return to_jsonb(saved);
end $$;
revoke all on function public.fleet(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fleet(uuid,jsonb) to service_role;
