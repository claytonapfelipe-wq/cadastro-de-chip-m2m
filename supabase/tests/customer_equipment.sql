begin;
select set_config('request.jwt.claim.sub',id::text,true)
from public.profiles where public.is_active_user(id) order by public.is_active_admin(id) limit 1;
set local role authenticated;
do $$
declare
 summary jsonb:=public.clientes_resumo();
 page jsonb;
 item jsonb;
 i int:=0;
 chips int:=0;
 tags int:=0;
 n int:=0;
begin
 loop
  page:=public.list_customers(jsonb_build_object('page',i));
  for item in select value from jsonb_array_elements(page->'rows') loop
   n:=n+1;
   if (item->>'tracker_count')::int is distinct from
      (select count(distinct nullif(btrim(imei),'')) from public.chips where client_id=(item->>'id')::uuid)
   then raise exception 'Contagem de IMEIs incorreta';end if;
   chips:=chips+(item->>'chip_count')::int;
   tags:=tags+(item->>'tag_count')::int;
  end loop;
  exit when n>=(page->>'total')::int or jsonb_array_length(page->'rows')=0;
  i:=i+1;
 end loop;
 if n is distinct from (summary->>'total')::int or chips is distinct from (summary->>'chips')::int
 or tags is distinct from (summary->>'airtags')::int then raise exception 'Totais divergentes'; end if;
end $$;
rollback;
