-- Existing rows keep their monthly value. Null means the plan is unconfirmed.
alter table public.chips
  add column tracker_mode text check (tracker_mode in ('compra','locacao')),
  add column plan_customer uuid,
  add column plan_months integer check (plan_months in (1,3,6,12)),
  add column plan_start date,
  add column plan_due date,
  add column plan_cents integer check (plan_cents > 0);

-- Other holder workflows may unlink or transfer without supplying a new contract.
create function public.guard_chip_plan() returns trigger language plpgsql set search_path = public as $$
begin
  if new.client_id is distinct from old.client_id and new.plan_customer is distinct from new.client_id
     or new.client_id is null and new.plan_customer is not null then
    new.plan_customer := null;
    new.tracker_mode := null;
    new.plan_months := null;
    new.plan_start := null;
    new.plan_due := null;
    new.plan_cents := null;
  elsif new.plan_months is not null and new.sale_cents is distinct from round(new.plan_cents::numeric/new.plan_months)::int then
    if new.plan_months=1 and new.sale_cents > 0 then
      new.plan_cents := new.sale_cents;
    else
      raise exception 'Altere o valor do plano na ficha do cliente.' using errcode='22023';
    end if;
  end if;
  return new;
end $$;
create trigger aa_guard_chip_plan before update on public.chips for each row execute function public.guard_chip_plan();

-- Same row locks and audit events as assign_chip. Input price is for the whole period.
CREATE OR REPLACE FUNCTION public.assign_service_plan(p_mode text, p_months integer, p_start date, p_due date, p_chip uuid, p_revision integer, p_expected_customer uuid, p_customer uuid, p_model text DEFAULT NULL::text, p_plate text DEFAULT NULL::text, p_confirm boolean DEFAULT false, p_imei text DEFAULT NULL::text, p_sale_cents integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.chips;
  b jsonb;
  n jsonb;
  action text;
  plate text := nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),'');
  model text := nullif(btrim(p_model),'');
  imei_novo text := nullif(regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g'), '');
  venda int := nullif(p_sale_cents, 0);
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select * into r from public.chips where id = p_chip for update;
  if not found then
    raise exception 'Chip não encontrado' using errcode='P0002';
  end if;

  if r.revision is distinct from p_revision
     or r.client_id is distinct from p_expected_customer then
    raise exception 'Vínculo alterado por outro usuário; atualize.' using errcode='40001';
  end if;

  if not coalesce(p_confirm, false) then
    raise exception 'Confirme explicitamente o vínculo ou transferência.' using errcode='22023';
  end if;

  perform 1 from public.customers where id in (r.client_id, p_customer) order by id for update;

  if p_customer is not null and r.reseller_id is not null then
    raise exception 'Chip esta com o revendedor %. Desvincule antes de passar ao cliente.',
      coalesce((select coalesce(trade_name, legal_name, name) from public.resellers where id = r.reseller_id), 'desconhecido')
      using errcode='22023';
  end if;

  if p_customer is not null
     and not exists (select 1 from public.customers where id = p_customer and active) then
    raise exception 'Selecione cliente ativo.' using errcode='22023';
  end if;

  if length(model) > 120
     or (plate is not null and plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') then
    raise exception 'Modelo muito longo ou placa inválida.' using errcode='22023';
  end if;

  -- ---------------------------------------------------------------------
  -- A ÚNICA trava do sistema, a pedido do dono:
  -- indo para um cliente, a linha precisa ter valor de venda.
  -- Já tendo valor, não precisa informar de novo.
  -- ---------------------------------------------------------------------
  if p_customer is not null
     and coalesce(r.sale_cents, 0) = 0
     and coalesce(venda, 0) = 0 then
    raise exception 'Informe o valor mensal da venda desta linha para vinculá-la. Sem ele o lucro não fecha no painel.'
      using errcode='22023';
  end if;

  if imei_novo is not null and length(imei_novo) <> 15 then
    raise warning 'IMEI com % dígitos (o normal é 15). Gravando assim mesmo.', length(imei_novo);
  end if;

  if p_customer is null or p_months is null or p_months not in (1,3,6,12)
     or p_start is null or p_due is null or p_due < p_start
     or p_mode not in ('compra','locacao') or p_mode is null
     or venda is null or venda not between 1 and 100000000
     or round(venda::numeric / p_months) < 1 then
    raise exception 'Revise modalidade, valor e datas do plano.' using errcode='22023';
  end if;
  action := case
    when p_customer is null then 'chip_desvinculado'
    when r.client_id is null then 'chip_vinculado'
    when r.client_id = p_customer then 'veiculo_editado'
    else 'chip_transferido' end;

  b := to_jsonb(r);
  perform set_config('app.chip_action', action, true);

  update public.chips
     set client_id = p_customer,
         vehicle_model = model,
         vehicle_plate = plate,
         imei = coalesce(imei_novo, imei),
         plan_customer = p_customer, tracker_mode = p_mode, plan_months = p_months,
         plan_start = p_start, plan_due = p_due, plan_cents = venda,
         sale_cents = round(venda::numeric / p_months)::int
   where id = p_chip
  returning to_jsonb(chips.*) into n;

  if r.client_id is not null then
    perform public.customer_event(r.client_id, p_chip, action, b, n);
  end if;
  if p_customer is not null and p_customer is distinct from r.client_id then
    perform public.customer_event(p_customer, p_chip, action, b, n);
  end if;
end $function$;
revoke all on function public.assign_service_plan(text,integer,date,date,uuid,integer,uuid,uuid,text,text,boolean,text,integer) from public,anon;
grant execute on function public.assign_service_plan(text,integer,date,date,uuid,integer,uuid,uuid,text,text,boolean,text,integer) to authenticated;

create function public.deactivate_reviewed_customer(p_id uuid,p_revision integer,p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare actual jsonb;
begin
  if not public.is_active_user(auth.uid()) then raise exception 'Acesso negado' using errcode='42501'; end if;
  perform 1 from public.chips where client_id=p_id order by id for update;
  perform 1 from public.customers where id=p_id for update;
  select coalesce(jsonb_object_agg(id::text, revision),'{}'::jsonb) into actual from public.chips where client_id=p_id;
  if actual is distinct from p_lines then raise exception 'Linhas alteradas. Confira os vínculos novamente.' using errcode='40001'; end if;
  perform public.customer_active(p_id,p_revision,false);
end $$;
revoke all on function public.deactivate_reviewed_customer(uuid,integer,jsonb) from public,anon;
grant execute on function public.deactivate_reviewed_customer(uuid,integer,jsonb) to authenticated;

-- Reuse the cancellation batch. If it fails the preceding unlink rolls back.
create function public.cancel_customer_line(p_chip uuid,p_revision integer,p_customer uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise exception 'Acesso negado' using errcode='42501'; end if;
 if p_customer is null or p_reason is null or length(trim(p_reason)) not between 1 and 200 or p_reason ~ '[[:cntrl:]]' then
   raise exception 'Informe o cliente e o motivo do cancelamento.' using errcode='22023';
 end if;
 perform public.change_chip_holder(p_chip,p_revision,p_customer,null,'outro');
 result:=public.cancel_chips_bulk(array[p_chip],'Motivo: '||trim(p_reason),false,auth.uid());
 if (result->>'linhas')::integer is distinct from 1 then raise exception 'Cancelamento não registrado.'; end if;
end $$;
revoke all on function public.cancel_customer_line(uuid,integer,uuid,text) from public,anon;
grant execute on function public.cancel_customer_line(uuid,integer,uuid,text) to authenticated;
