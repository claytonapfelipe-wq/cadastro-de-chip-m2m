begin;
do $$
declare c public.chips; d public.chips; u uuid;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select * into strict c from public.chips where status='ativo' and client_id is null and reseller_id is null limit 1;
 perform public.classify_free_line(c.id,c.revision,'interno');
 select * into strict d from public.chips where id=c.id;
 if d.operational_review is distinct from 'interno' or (to_jsonb(d)-array['updated_by','updated_at','revision','operational_review'])<>(to_jsonb(c)-array['updated_by','updated_at','revision','operational_review']) then raise exception 'unexpected change'; end if;
 begin
 perform public.classify_free_line(c.id,c.revision,'emEstoque');
 raise exception 'stale accepted';
 exception when others then if sqlerrm not like 'Linha alterada%' then raise; end if; end;
 if not exists(select 1 from public.chip_history where chip_id=c.id and actor_id=u and after_data->>'operational_review'='interno') then raise exception 'audit'; end if;
end $$;
rollback;
