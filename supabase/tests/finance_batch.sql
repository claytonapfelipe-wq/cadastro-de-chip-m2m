begin;
do $$
declare a public.chips; b public.chips; u uuid; payload jsonb; original jsonb; revised jsonb; m text:=to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM');
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 select * into strict a from public.chips where status='ativo' and client_id is null and reseller_id is null and operational_review is null and cost_cents>0 order by id limit 1;
 select * into strict b from public.chips where status='ativo' and client_id is null and reseller_id is null and operational_review is null and cost_cents>0 and id>a.id order by id limit 1;
 payload:=jsonb_build_array(jsonb_build_object('id',a.id,'revision',a.revision),jsonb_build_object('id',b.id,'revision',b.revision));
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin perform public.classify_free_batch(payload,'interno'); raise exception 'permission failure'; exception when insufficient_privilege then null; end;
 begin perform public.company_finance(m); raise exception 'finance permission failure'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 original:=public.company_finance(m);
 begin perform public.classify_free_batch(jsonb_set(payload,'{1,revision}','0'),'interno'); raise exception 'stale accepted';
 exception when others then if sqlerrm not like 'Linha alterada%' then raise; end if; end;
 if exists(select from public.chips where id=a.id and revision<>a.revision) then raise exception 'partial write';end if;
 begin perform public.classify_free_batch(payload||payload,'interno');raise exception 'duplicates';exception when invalid_parameter_value then null;end;
 if public.classify_free_batch(payload,'avaliarCancelamento')<>2 then raise exception 'count';end if;
 revised:=public.company_finance(m);
 if (revised->>'savings')::bigint-(original->>'savings')::bigint<>a.cost_cents+b.cost_cents or
 (revised-array['candidates','savings'])<>(original-array['candidates','savings']) then raise exception 'totals'; end if;
 if (select count(*) from public.chips where id in(a.id,b.id) and client_id is null and reseller_id is null and status='ativo' and operational_review='avaliarCancelamento')<>2 then raise exception 'links';end if;
end $$;
rollback;
