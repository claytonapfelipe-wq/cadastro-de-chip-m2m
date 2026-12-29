begin;
do $$
begin
 begin
  perform public.company_finance('2026-12');
  raise exception 'Consulta sem administrador aceita';
 exception when insufficient_privilege then null; end;
end $$;
do $$begin perform set_config('request.jwt.claims',jsonb_build_object('sub',(select id from profiles where is_active_admin(id) limit 1))::text,true);end$$;
do $$
declare
 d jsonb;
 m date;
 expected bigint;
begin
 for m in select generate_series('2026-12-01'::date,'2027-11-01'::date,interval '1 month') loop
   d:=public.company_finance(to_char(m,'YYYY-MM'));
   select coalesce(sum(c.cost_cents),0) into expected from public.chips c where status='ativo';
   if (d->>'cost')::bigint is distinct from expected then raise exception 'Custo divergente'; end if;
   select coalesce(sum(t.plan_cents),0) into expected from airtags t join customers c on c.id=t.customer_id
    where t.status='ativa' and c.active and exists(
      select from generate_series(date_trunc('month',t.plan_due::timestamp),m,make_interval(months=>t.plan_months)) due where due=m);
   if (d->>'tagRevenue')::bigint is distinct from expected then raise exception 'AirTags divergentes'; end if;
   select coalesce(sum(case when t.plan_due is null or t.plan_months is null then t.sale_cents else t.plan_cents end),0) into expected
    from chips t join customers c on c.id=t.client_id
    where t.status='ativo' and c.active and t.reseller_id is null and
    (t.plan_due is null or t.plan_months is null or exists(
      select from generate_series(date_trunc('month',t.plan_due::timestamp),m,make_interval(months=>t.plan_months)) due where due=m));
   if (d->>'chipRevenue')::bigint is distinct from expected then raise exception 'Planos divergentes'; end if;
 end loop;
end $$;
select 'company_ok' result;
rollback;
