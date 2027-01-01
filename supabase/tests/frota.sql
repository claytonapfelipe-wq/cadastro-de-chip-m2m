-- Executar isoladamente com uma sessão administrativa e um cliente ativo de teste.
begin;
do $$
declare cid uuid; a jsonb; b jsonb; r jsonb; c cb_msg.people;
begin
 select id into strict cid from public.customers where active limit 1;
 c.id:=cid;c.kind:='cliente';
 perform public.fleet(auth.uid(),'{"op":"model","model":"TK-103","tech":"2G"}');
 a:=public.fleet(auth.uid(),jsonb_build_object('op','save','customer',cid,'phone','41999990001','plate','TEST001','vehicle','Teste','imei','987654321012345','model','TK-103','platform',3500));
 b:=public.fleet(auth.uid(),a||'{"id":null,"op":"save","phone":"41999990002","imei":"987654321012346","model":"j16w","plate":"TEST002"}');
 r:=cb_msg.extra(c,'{{lista_equipamentos_2g}}');
 assert r->>'lista_equipamentos_2g' like '%TEST001%' and r->>'lista_equipamentos_2g' not like '%TEST002%';
 perform public.fleet(auth.uid(),a||'{"op":"stage","stage":"Agendado"}');
 assert public.fleet(auth.uid(),a||'{"op":"progress"}')->>(a->>'id')='Agendado';
 perform public.fleet(auth.uid(),a||'{"op":"save","model":"J16"}');
 assert public.fleet(auth.uid(),a||'{"op":"progress"}')->>(a->>'id')='Concluído';
 perform public.fleet(auth.uid(),'{"op":"targets"}');
 perform public.fleet(auth.uid(),'{"op":"catalog"}');
 perform public.fleet(auth.uid(),a||'{"op":"list"}');
 perform public.fleet(auth.uid(),a||'{"op":"discard"}');
 assert not exists(select from cb_fleet.inventory where id=(a->>'id')::uuid);
 update public.customers set active=false where id=cid;
 assert not exists(select from cb_fleet.inventory where id=(b->>'id')::uuid);
end $$;
rollback;
