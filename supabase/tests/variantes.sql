begin;
do $$
declare a jsonb; b jsonb; u uuid:=auth.uid();
begin
 assert (select tech from cb_fleet.catalog where key='M16')='4G';
 assert (select tech from cb_fleet.catalog where key='J14')='2G';
 a:=public.fleet(u,'{"op":"createModel","model":"TEST123","tech":"2G"}');
 b:=public.fleet(u,jsonb_build_object('op','createModel','model','Test123 LTE','tech','4G','parent',a->>'ref'));
 a:=public.fleet(u,a||'{"op":"editModel","model":"Teste123"}');
 assert a->'aliases' ? 'TEST123';
 assert b->>'parent'=a->>'ref' and b->>'tech'='4G';
 begin
 perform public.fleet(u,'{"op":"createModel","model":"Test-123","tech":"4G"}');
 raise exception 'Duplicado aceito';
 exception when unique_violation then null;end;
end $$;
rollback;
