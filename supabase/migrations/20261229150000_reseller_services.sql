-- Compare the whole order, not an individual payment. Serialize against the monthly close.
create function public.guard_reseller_service() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 period text;
 title text:=public.normalize_name(new.description);
 issued public.reseller_invoices;
begin
 perform 1 from public.resellers where id=new.reseller_id for update;
 if tg_table_name='reseller_manual_charges' then
   period:=new.competence;
 else
   period:=to_char(new.first_due_date,'YYYY-MM');
 end if;
 if exists(select from public.reseller_manual_charges m where m.reseller_id=new.reseller_id
     and m.status<>'cancelada' and m.competence=period and m.total_cents=new.total_cents
     and public.normalize_name(m.description)=title) or exists(
   select from public.reseller_installment_plans p where p.reseller_id=new.reseller_id
     and to_char(p.first_due_date,'YYYY-MM')=period and p.total_cents=new.total_cents
     and public.normalize_name(p.description)=title) then
   raise exception 'Já existe avulso ou carnê com a mesma descrição e valor neste mês. Confira o histórico. Para outro serviço, identifique a placa ou OS na descrição.' using errcode='22023';
 end if;
 select * into issued from public.reseller_invoices where reseller_id=new.reseller_id and competence=period;
 if (issued.id is null and exists(
      select from public.reseller_charges c where c.reseller_id=new.reseller_id and c.active
      and public.normalize_name(c.label)=title and c.quantity::bigint*c.unit_cents=new.total_cents))
    or (issued.status<>'cancelada' and exists(
      select from jsonb_array_elements(issued.service_order->'itens') item
      cross join lateral jsonb_array_elements(item->'itens') svc
      where item->>'tipo'='servicos' and public.normalize_name(svc->>'label')=title
      and (svc->>'total_cents')::bigint=new.total_cents)) then
   raise exception 'Este serviço já consta na mensalidade. Confira os recorrentes ou identifique a OS na descrição.' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function public.guard_reseller_service() from public,anon,authenticated;
create trigger check_manual_service before insert on public.reseller_manual_charges
for each row execute function public.guard_reseller_service();
create trigger check_plan_service before insert on public.reseller_installment_plans
for each row execute function public.guard_reseller_service();

-- Catch the reverse sequence too: an external order followed by a monthly contract.
create function public.guard_invoice_services() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(
   select from public.reseller_charges c join (
    select description,total_cents from public.reseller_manual_charges
     where reseller_id=new.reseller_id and competence=new.competence and status<>'cancelada'
    union all
    select description,total_cents from public.reseller_installment_plans
     where reseller_id=new.reseller_id and to_char(first_due_date,'YYYY-MM')=new.competence
   ) extra on public.normalize_name(extra.description)=public.normalize_name(c.label)
    and extra.total_cents=c.quantity::bigint*c.unit_cents
   where c.reseller_id=new.reseller_id and c.active
 ) then
   raise exception 'Possível duplicidade entre mensalidade e avulso ou carnê. Confira os serviços antes do fechamento.' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function public.guard_invoice_services() from public,anon,authenticated;
create trigger aa_guard_invoice_services before insert on public.reseller_invoices
for each row execute function public.guard_invoice_services();
CREATE OR REPLACE FUNCTION public.save_reseller_charges(p_reseller uuid, p_items jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_user uuid := auth.uid(); v_item jsonb; v_saved integer := 0; v_services integer;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor nao encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lista de servicos invalida.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.resellers WHERE id=p_reseller FOR UPDATE;
  IF EXISTS(SELECT FROM jsonb_array_elements(p_items) i GROUP BY i->>'key' HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Identificador de serviço duplicado no catálogo.' USING ERRCODE='22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF coalesce((v_item ->> 'quantity')::integer, 0) > 0 THEN
      INSERT INTO public.reseller_charges
        (reseller_id, key, label, kind, quantity, unit_cents, active)
      VALUES (p_reseller, v_item ->> 'key', v_item ->> 'label',
        CASE WHEN v_item ->> 'kind' = 'modulo' THEN 'modulo' ELSE 'servico' END,
        (v_item ->> 'quantity')::integer,
        coalesce((v_item ->> 'unit_cents')::integer, 0), true)
      ON CONFLICT (reseller_id, key) DO UPDATE SET
        quantity = excluded.quantity, unit_cents = excluded.unit_cents,
        label = excluded.label, kind = excluded.kind, active = true, updated_at = now();
      v_saved := v_saved + 1;
    ELSE
      UPDATE public.reseller_charges
         SET quantity = 0, active = false, updated_at = now()
       WHERE reseller_id = p_reseller AND key = v_item ->> 'key';
    END IF;
  END LOOP;

  IF EXISTS(SELECT FROM public.reseller_charges WHERE reseller_id=p_reseller AND active
      GROUP BY public.normalize_name(label) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Serviço repetido. Ajuste a quantidade no mesmo item.' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(sum(quantity::bigint*unit_cents),0) INTO v_services
    FROM public.reseller_charges WHERE reseller_id=p_reseller AND active;
  UPDATE public.reseller_vehicle_counts c
    SET calculated_cents=c.calculated_cents+v_services-(c.breakdown->>'servicos_cents')::int,
        breakdown=c.breakdown||jsonb_build_object('servicos_cents',v_services,
          'total_cents',c.calculated_cents+v_services-(c.breakdown->>'servicos_cents')::int)
    WHERE c.reseller_id=p_reseller AND c.breakdown ? 'servicos_cents'
      AND NOT EXISTS(SELECT FROM public.reseller_invoices i WHERE i.reseller_id=p_reseller AND i.competence=c.competence);
  RETURN v_saved;
END $function$;
