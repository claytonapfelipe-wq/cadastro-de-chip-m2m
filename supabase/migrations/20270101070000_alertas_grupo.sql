-- A inscrição sem categorias guarda o contato sem ativar notificações.
create function public.msg_staff_contacts(uid uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 item jsonb; sid uuid; dest text; addr text; prev cb_msg.bell;
 mid uuid; daily uuid:=(p->>'daily')::uuid; mode text:=p->>'op';
begin
 if not coalesce(public.is_active_admin(uid),false) then raise insufficient_privilege;end if;
 if mode='batch' then
  if p->>'consent' is distinct from 'true' or jsonb_typeof(p->'rows') is distinct from 'array'
    or jsonb_array_length(p->'rows') not between 1 and 500 then raise invalid_parameter_value;end if;
  if daily is not null then
   perform 1 from cb_msg.models where id=daily and kind='equipe' and active and line_event is null for share;
   if not found then raise invalid_parameter_value;end if;
  end if;
  for item in select value from jsonb_array_elements(p->'rows') order by value->>'staff' loop
   sid:=(item->>'staff')::uuid;
   dest:=item->>'phone';
   select btrim(email) into strict addr from public.profiles where id=sid and active for update;
   select * into prev from cb_msg.bell where staff=sid for update;
   if addr is distinct from item->>'email' or coalesce(prev.revision,0) is distinct from (item->>'revision')::int
    or coalesce(dest,'') !~ '^55[1-9][0-9][2-9][0-9]{7,8}$'
    or (daily is not null and coalesce(addr,'') !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$')
    then raise invalid_parameter_value;end if;
   if prev.phone is distinct from dest or prev.categories is distinct from array(select jsonb_array_elements_text(item->'categories'))
    or not coalesce(public.is_active_admin(prev.actor),false) then
    perform public.msg_bell(uid,item||jsonb_build_object('op','save','consent',true,'include',p->>'include'));
   end if;
   -- Mantém os resumos ativos no mesmo número sem recriar inscrições inalteradas.
   for mid in select a.model from cb_msg.alerts a where a.staff=sid and a.phone<>dest loop
    update cb_msg.alerts set phone=dest,actor=uid where staff=sid and model=mid;
    update cb_msg.queue set state='cancelled',changed_by=uid,detail='WhatsApp da equipe atualizado'
      where recipient=sid and model=mid and auto_day is not null and state='pending';
   end loop;
   if daily is not null and not exists(select from cb_msg.alerts where staff=sid and model=daily) then
    perform public.msg_admin(uid,jsonb_build_object('op','alert','model',daily,'recipient',sid,'phone',dest,'enabled',true));
   end if;
  end loop;
 elsif mode is distinct from 'list' then raise invalid_parameter_value;end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('staff',r.id,'name',r.full_name,'email',coalesce(btrim(r.email),''),
 'phone',coalesce(b.phone,(select min(phone) from cb_msg.alerts where staff=r.id having count(distinct phone)=1),''),
 'categories',coalesce(b.categories,'{}'),'revision',coalesce(b.revision,0)) order by r.full_name,r.id),'[]')
 from public.profiles r left join cb_msg.bell b on b.staff=r.id where r.active);
end $$;
revoke all on function public.msg_staff_contacts(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.msg_staff_contacts(uuid,jsonb) to service_role;
