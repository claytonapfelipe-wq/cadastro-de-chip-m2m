create schema cb_fleet;
revoke all on schema cb_fleet from public,anon,authenticated;
create function cb_fleet.key(text) returns text language sql immutable as $$
 select regexp_replace(upper($1),'[ ._-]','','g')
$$;
create table cb_fleet.catalog(
 model text primary key check(length(model) between 1 and 64),
 tech text not null check(tech in ('2G','4G','Revisar')),
 key text generated always as (cb_fleet.key(model)) stored unique check(key<>'')
);
insert into cb_fleet.catalog(model,tech) values
 ('J16','4G'),('J24','4G'),('EC33','4G'),('J16W','4G'),
 ('TK103','2G'),('TK311','2G'),('TK303','2G'),('GT06','2G'),('GT02','2G'),('F1','2G'),('Sunteck 31U','2G');
create table cb_fleet.lines(
 id uuid primary key default gen_random_uuid(), customer uuid not null references public.customers,
 phone text not null check(phone ~ '^[0-9]{10,15}$'), iccid text check(iccid ~ '^[0-9]{15,22}$'),
 plate text not null check(length(plate) between 1 and 20), vehicle text not null check(length(vehicle) between 1 and 100),
 imei text not null check(imei ~ '^[0-9]{14,17}$'), model text not null check(length(model) between 1 and 64),
 platform integer not null check(platform>=0), discarded timestamptz
);
create index on cb_fleet.lines(customer) where discarded is null;
create unique index on cb_fleet.lines(phone) where discarded is null;
create unique index on cb_fleet.lines(imei) where discarded is null;
create unique index on cb_fleet.lines(iccid) where discarded is null;
create table cb_fleet.events(
 seq bigint generated always as identity primary key, actor uuid not null, stamp timestamptz default now(),
 op text not null, target uuid, snapshot jsonb not null
);
create index on cb_fleet.events(target,seq desc);
create view cb_fleet.inventory as
select x.*,coalesce(t.tech,'Revisar') tech from (
 select id,client_id customer,reseller_id reseller,tracker_model model,imei,vehicle_plate plate,vehicle_model vehicle
 from public.chips where status='ativo' and disposed_at is null
 union all
 select l.id,l.customer,null,l.model,l.imei,l.plate,l.vehicle from cb_fleet.lines l
 join public.customers c on c.id=l.customer and c.active where discarded is null
) x left join cb_fleet.catalog t on t.key=cb_fleet.key(x.model);

create function public.fleet(uid uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=uid; op text:=p->>'op'; cid uuid:=(p->>'customer')::uuid;
 lid uuid:=(p->>'id')::uuid; l cb_fleet.lines; s jsonb; admin boolean:=coalesce(public.is_active_admin(u),false);
begin
 if u is null or not coalesce(public.is_active_user(u),false) then raise insufficient_privilege;end if;
 if op='catalog' then return (select jsonb_agg(t order by model) from cb_fleet.catalog t);end if;
 if op='list' then
 return jsonb_build_object('admin',admin,'lines',(select coalesce(jsonb_agg(l1 order by plate),'[]') from cb_fleet.lines l1 where customer=cid and discarded is null));
 end if;
 if not admin then raise insufficient_privilege;end if;
 if op='targets' then
 return (select coalesce(jsonb_agg(distinct a),'[]') from (
 select customer id,'cliente' kind,tech from cb_fleet.inventory where customer is not null
 union all select reseller,'revendedor',tech from cb_fleet.inventory where reseller is not null) a);
 elsif op='model' then
 insert into cb_fleet.catalog(model,tech) values(trim(p->>'model'),p->>'tech')
 on conflict(key) do update set tech=excluded.tech returning to_jsonb(catalog.*) into s;
 elsif op='stage' then
 if coalesce(p->>'stage','') not in ('Pendente','Comunicado','Agendado','Recusado') then raise invalid_parameter_value;end if;
 select to_jsonb(i)||jsonb_build_object('stage',p->>'stage') into strict s from cb_fleet.inventory i
 where i.id=lid and customer=cid and tech='2G';
 elsif op='progress' then
 return (select coalesce(jsonb_object_agg(i.id,case when i.tech='4G' and e.snapshot is not null then 'Concluído'
 when i.tech='2G' and i.imei is not distinct from (e.snapshot->>'imei') then e.snapshot->>'stage' end),'{}')
 from cb_fleet.inventory i left join lateral (select snapshot from cb_fleet.events where target=i.id and events.op='stage' and snapshot->>'customer'=cid::text order by seq desc limit 1) e on true where i.customer=cid);
 elsif op='discard' then
 update cb_fleet.lines set discarded=now() where customer=cid and id=lid and discarded is null returning * into strict l;
 s:=to_jsonb(l);
 elsif op='save' then
 perform 1 from public.customers where id=cid and active for update;
 if not found then raise exception 'Cliente inativo';end if;
 l:=jsonb_populate_record(null::cb_fleet.lines,p-'discarded');
 if exists(select from public.chips where disposed_at is null and (iccid=l.iccid or imei=l.imei or msisdn=l.phone)) then
 raise exception 'Identificador já cadastrado em Chips M2M';end if;
 if lid is null then
 insert into cb_fleet.lines(customer,phone,iccid,plate,vehicle,imei,model,platform)
 values(cid,l.phone,l.iccid,l.plate,l.vehicle,l.imei,l.model,l.platform) returning * into l;
 else
 update cb_fleet.lines set phone=l.phone,iccid=l.iccid,plate=l.plate,vehicle=l.vehicle,imei=l.imei,model=l.model,platform=l.platform
 where customer=cid and id=lid and discarded is null returning * into strict l;
 end if;
 lid:=l.id;s:=to_jsonb(l);
 else raise invalid_parameter_value;end if;
 insert into cb_fleet.events(actor,op,target,snapshot) values(u,op,lid,s);
 return s;
end $$;
revoke all on function public.fleet(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fleet(uuid,jsonb) to service_role;

alter function cb_msg.extra(cb_msg.people,text) rename to extra_before_fleet;
create function cb_msg.extra(c cb_msg.people,b text) returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb:=cb_msg.extra_before_fleet(c,b);
begin
 if b ~ '\{\{(lista_equipamentos|total_rastreadores)_[24]g\}\}' then
 select result||jsonb_build_object(
 'lista_equipamentos_2g',string_agg(concat_ws(' · ',vehicle,plate,model),chr(10) order by plate,id) filter(where tech='2G'),
 'lista_equipamentos_4g',string_agg(concat_ws(' · ',vehicle,plate,model),chr(10) order by plate,id) filter(where tech='4G'),
 'total_rastreadores_2g',count(*) filter(where tech='2G'),
 'total_rastreadores_4g',count(*) filter(where tech='4G')) into result
 from cb_fleet.inventory where (case c.kind when 'cliente' then customer when 'revendedor' then reseller end)=c.id;
 end if;
 return result;
end $$;
revoke all on function cb_msg.extra(cb_msg.people,text) from public,anon,authenticated,service_role;
