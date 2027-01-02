begin;
do $$
declare res jsonb; item jsonb; f text;
begin
 perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and not public.is_active_admin(id) limit 1),true);
 assert not has_function_privilege('anon','public.customer_board(jsonb)','execute');
 res:=public.customer_board('{}');
 assert (res->>'total')::int=(select count(*) from public.customers);
 assert jsonb_array_length(res->'rows')<=4;
 foreach f in array array['1','3','6','12'] loop
 for item in select value from jsonb_array_elements(public.customer_board(jsonb_build_object('cycle',f))->'rows') loop
 assert item->'cycles' @> to_jsonb(f::int);
 end loop;
 end loop;
 assert not exists(select from jsonb_array_elements(public.customer_board('{"alerts":"1"}')->'rows') where (value->>'flags')::int=0);
end $$;
rollback;
