-- Isolated test database only. All fixtures are rolled back.
begin;
do $$
declare
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid();
 alice jsonb:=jsonb_build_object('uid',a,'sid',x);
 bob jsonb:=jsonb_build_object('uid',b,'sid',y);
 first_pin text:=repeat('a',64);
 next_pin text:=repeat('b',64);
 backup text:=repeat('c',64);
 proof uuid:=gen_random_uuid();
begin
 insert into auth.users(id) values(a),(b);
 insert into auth.sessions(id,user_id) values(x,a),(y,b);
 insert into public.user_roles(user_id,role) values(a,'administrador'),(b,'colaborador');
 assert not has_function_privilege('authenticated','public.carblock_pin(jsonb)','execute');
 assert not has_function_privilege('anon','public.carblock_pin(jsonb)','execute');
 assert public.carblock_pin(alice||'{"op":"start"}')->>'status'='create';
 assert public.carblock_pin(alice||'{"op":"session"}')->>'status'='invalid';
 assert public.carblock_pin(alice||jsonb_build_object('op','create','candidate',first_pin,'rescue',backup))->>'issue'='true';
 assert public.carblock_pin(bob||'{"op":"start"}')->>'status'='create';
 assert public.carblock_pin(bob||jsonb_build_object('op','create','candidate',first_pin))->>'status'='invalid';
 assert public.carblock_pin(bob||jsonb_build_object('op','create','candidate',next_pin))->>'status'='ok';
 assert public.carblock_pin(bob||jsonb_build_object('op','change','current',next_pin,'candidate',first_pin))->>'status'='invalid';
 assert public.carblock_pin(bob||jsonb_build_object('op','change','current',next_pin,'candidate',repeat('d',64)))->>'status'='ok';
 for i in 1..4 loop
   assert public.carblock_pin(bob||jsonb_build_object('op','enter','current',first_pin))->>'status'='invalid';
 end loop;
 assert public.carblock_pin(bob||jsonb_build_object('op','enter','current',first_pin))->>'status'='locked';
 assert (select locked_until=now()+interval '15 minutes' from carblock_security.pins where uid=b);
 assert public.carblock_pin(bob||jsonb_build_object('op','enter','current',repeat('d',64)))->>'status'='locked';
 update carblock_security.pins set locked_until=now()-interval '1 second' where uid=b;
 assert public.carblock_pin(bob||jsonb_build_object('op','enter','current',repeat('d',64)))->>'status'='ok';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',x,'role','authenticated')::text,true);
 perform set_config('request.path','/rpc/cancel_chips_bulk',true);
 perform set_config('request.headers',jsonb_build_object('x-pin-proof',proof)::text,true);
 begin perform public.carblock_pin_check();raise exception 'missing approval';exception when insufficient_privilege then null;end;
 assert public.carblock_pin(alice||jsonb_build_object('op','approve','current',first_pin,'proof',proof))->>'status'='ok';
 perform public.carblock_pin_check();
 begin perform public.carblock_pin_check();raise exception 'reused approval';exception when insufficient_privilege then null;end;
 assert public.carblock_pin(alice||jsonb_build_object('op','reset','current',first_pin,'target',b))->>'status'='ok';
 assert public.carblock_pin(bob||'{"op":"session"}')->>'status'='invalid';
 assert public.carblock_pin(bob||'{"op":"start"}')->>'status'='create';
 assert public.carblock_pin(jsonb_build_object('op','recover','key',backup,'candidate',next_pin))->>'status'='ok';
 assert public.carblock_pin(alice||'{"op":"session"}')->>'status'='invalid';
 assert public.carblock_pin(alice||jsonb_build_object('op','finish','key',backup,'candidate',next_pin))->>'status'='ok';
 assert public.carblock_pin(jsonb_build_object('op','recover','key',backup,'candidate',first_pin))->>'status'='invalid';
end $$;
rollback;
