-- Compare confirmed amounts per partner and count only inserts. A stale preview rolls back the batch.
create function public.confirm_reseller_batch(p_competence text,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r record;
 cycle jsonb;
 outcome jsonb;
 generated int:=0;
 preserved int:=0;
 paid int:=0;
 total bigint:=0;
 pending jsonb:='[]';
 expected jsonb:='{}';
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_competence is null then raise invalid_parameter_value; end if;
 cycle:=public.reseller_cycle(p_competence);
 for r in select id,coalesce(nullif(trade_name,''),name) label from public.resellers
   where active order by id for update loop
   begin
     outcome:=public.close_reseller_count_and_register_invoice(r.id,p_competence);
     if (outcome->>'invoice_created')::boolean then
       generated:=generated+1;
       total:=total+(outcome->>'total_cents')::bigint;
       expected:=expected||jsonb_build_object(r.id::text,outcome->'total_cents');
     else
       preserved:=preserved+1;
       if outcome->>'invoice_status'='paga' then paid:=paid+1; end if;
     end if;
   exception when invalid_parameter_value then
     pending:=pending||jsonb_build_array(jsonb_build_object('name',r.label,'reason',sqlerrm));
     if p_expected ? r.id::text then
       expected:=expected||jsonb_build_object(r.id::text,p_expected->(r.id::text));
     end if;
   end;
 end loop;
 if p_expected is not null and expected<>p_expected then
   raise exception 'A previsão mudou. Atualize e confira o lote novamente.' using errcode='40001';
 end if;
 return jsonb_build_object('competence',p_competence,'generated',generated,'preserved',preserved,
   'skipped_paid',paid,'pending',pending,'total_cents',total,'due_date',cycle->>'due_date');
end $$;
revoke all on function public.confirm_reseller_batch(text,jsonb) from public,anon;
grant execute on function public.confirm_reseller_batch(text,jsonb) to authenticated;

create or replace function public.close_reseller_competence(p_competence text)
returns jsonb language sql security definer set search_path='' as $$
 select public.confirm_reseller_batch(p_competence,null);
$$;
notify pgrst,'reload schema';
