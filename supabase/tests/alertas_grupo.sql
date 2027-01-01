begin;
do $$
declare a uuid; users jsonb; payload jsonb; saved jsonb; mid uuid;
begin
 select id into strict a from public.profiles where public.is_active_admin(id) limit 1;
 assert not has_function_privilege('authenticated','public.msg_staff_contacts(uuid,jsonb)','execute');
 users:=public.msg_staff_contacts(a,'{"op":"list"}');
 assert jsonb_array_length(users)>1;
 begin perform public.msg_staff_contacts((select id from public.profiles where active and not public.is_active_admin(id) limit 1),'{"op":"list"}');raise exception 'admin';exception when insufficient_privilege then null;end;
 update cb_msg.models set active=true where kind='equipe' and line_event is null;
 select id into mid from cb_msg.models where kind='equipe' and active and line_event is null limit 1;
 assert mid is not null;
 select jsonb_build_object('op','batch','consent',true,'daily',mid,'rows',jsonb_agg(value||jsonb_build_object('phone','5541999999999','categories',array['mensalidade','linhas']) order by value->>'staff')) into payload from jsonb_array_elements(users);
 begin
 perform public.msg_staff_contacts(a,jsonb_set(payload,'{rows,-1,phone}','"123"'));
 raise exception 'telefone';
 exception when invalid_parameter_value then null;end;
 assert users=public.msg_staff_contacts(a,'{"op":"list"}');
 saved:=public.msg_staff_contacts(a,payload);
 assert (select count(*) from cb_msg.alerts where model=mid and phone='5541999999999')=jsonb_array_length(users);
 assert not exists(select from jsonb_array_elements(saved) where value->>'phone'<>'5541999999999' or jsonb_array_length(value->'categories')<>2);
 begin perform public.msg_staff_contacts(a,payload);raise exception 'revisao';exception when invalid_parameter_value then null;end;
 assert saved=public.msg_staff_contacts(a,'{"op":"list"}');
 payload:=jsonb_build_object('op','batch','consent',true,'rows',jsonb_build_array((saved->0)||jsonb_build_object('phone','5541999999998','categories','[]'::jsonb)));
 saved:=public.msg_staff_contacts(a,payload);
 assert saved->0->>'phone'='5541999999998' and saved->0->'categories'='[]'::jsonb;
 assert exists(select from cb_msg.alerts where model=mid and staff=(saved->0->>'staff')::uuid and phone='5541999999998');
end $$;
rollback;
