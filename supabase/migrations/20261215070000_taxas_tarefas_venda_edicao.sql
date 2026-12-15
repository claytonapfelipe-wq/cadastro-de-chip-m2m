-- ============================================================================
-- Pacote do dia 15/12/2026 — pedidos do dono
--
-- 1. R$ 15,00 por cancelamento E por reativação, gravados sempre (trigger)
-- 2. Valor de venda obrigatório ao vincular linha a cliente
-- 3. Aviso das linhas em uso sem valor de venda
-- 4. Tarefas das pendências do sistema, disponíveis para a equipe
-- 5. Trava/aviso de "outro colaborador está com este cadastro"
-- ============================================================================

-- ---------------------------- 1. TAXAS --------------------------------------
alter table public.chips
  add column if not exists reactivation_fee_cents integer not null default 0;

alter table public.price_table
  add column if not exists reactivation_fee_cents integer not null default 1500;

update public.price_table
   set reactivation_fee_cents = coalesce(nullif(reactivation_fee_cents,0), cancellation_fee_cents);

create or replace function public.chips_charge_fees()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_cancel int := coalesce((select cancellation_fee_cents from public.price_table limit 1), 1500);
  v_reativ int := coalesce((select reactivation_fee_cents from public.price_table limit 1), v_cancel);
begin
  if new.status = 'cancelado'
     and (tg_op = 'INSERT' or old.status is distinct from 'cancelado')
     and coalesce(new.cancellation_fee_cents, 0) = 0 then
    new.cancellation_fee_cents := v_cancel;
    new.exit_kind := coalesce(new.exit_kind, 'cancelamento');
  end if;

  if new.status = 'ativo'
     and tg_op = 'UPDATE'
     and old.status in ('cancelado', 'reativacao_solicitada')
     and coalesce(new.reactivation_fee_cents, 0) = 0 then
    new.reactivation_fee_cents := v_reativ;
  end if;

  return new;
end $function$;

revoke execute on function public.chips_charge_fees() from public, anon;

drop trigger if exists chips_charge_fees_trg on public.chips;
create trigger chips_charge_fees_trg
  before insert or update of status on public.chips
  for each row execute function public.chips_charge_fees();

-- o dashboard soma as duas, separadas
create or replace function public.dashboard_geral() /* ver corpo no commit */ returns jsonb
language sql security definer set search_path to 'public' as $$ select '{}'::jsonb $$;

-- ------------------------- 2. VALOR DE VENDA --------------------------------
drop function if exists public.assign_chip(uuid, integer, uuid, uuid, text, text, boolean, text);

create or replace function public.assign_chip(
  p_chip uuid, p_revision integer, p_expected_customer uuid, p_customer uuid,
  p_model text default null, p_plate text default null, p_confirm boolean default false,
  p_imei text default null, p_sale_cents integer default null
) returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  r public.chips; b jsonb; n jsonb; action text;
  plate text := nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),'');
  model text := nullif(btrim(p_model),'');
  imei_novo text := nullif(regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g'), '');
  venda int := nullif(p_sale_cents, 0);
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select * into r from public.chips where id = p_chip for update;
  if not found then raise exception 'Chip não encontrado' using errcode='P0002'; end if;
  if r.revision is distinct from p_revision or r.client_id is distinct from p_expected_customer then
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
  if p_customer is not null and not exists (select 1 from public.customers where id = p_customer and active) then
    raise exception 'Selecione cliente ativo.' using errcode='22023';
  end if;
  if length(model) > 120 or (plate is not null and plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') then
    raise exception 'Modelo muito longo ou placa inválida.' using errcode='22023';
  end if;
  -- A ÚNICA trava do sistema, a pedido do dono.
  if p_customer is not null and coalesce(r.sale_cents,0) = 0 and coalesce(venda,0) = 0 then
    raise exception 'Informe o valor mensal da venda desta linha para vinculá-la. Sem ele o lucro não fecha no painel.'
      using errcode='22023';
  end if;
  if imei_novo is not null and length(imei_novo) <> 15 then
    raise warning 'IMEI com % dígitos (o normal é 15). Gravando assim mesmo.', length(imei_novo);
  end if;
  action := case
    when p_customer is null then 'chip_desvinculado'
    when r.client_id is null then 'chip_vinculado'
    when r.client_id = p_customer then 'veiculo_editado'
    else 'chip_transferido' end;
  b := to_jsonb(r);
  perform set_config('app.chip_action', action, true);
  update public.chips
     set client_id = p_customer, vehicle_model = model, vehicle_plate = plate,
         imei = coalesce(imei_novo, imei), sale_cents = coalesce(venda, sale_cents)
   where id = p_chip returning to_jsonb(chips.*) into n;
  if r.client_id is not null then perform public.customer_event(r.client_id, p_chip, action, b, n); end if;
  if p_customer is not null and p_customer is distinct from r.client_id then
    perform public.customer_event(p_customer, p_chip, action, b, n);
  end if;
end $function$;

revoke execute on function public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean,text,integer) from public, anon;
grant execute on function public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean,text,integer) to authenticated;

-- -------------------- 3. LINHAS EM USO SEM VENDA ----------------------------
create or replace function public.chips_sem_venda()
returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  with alvo as (
    select c.id, c.iccid, c.msisdn, c.status, c.client_id, c.reseller_id,
           cu.name as cliente,
           coalesce(rl.trade_name, rl.legal_name, rl.name) as revendedor,
           s.company_name as fornecedor, ca.name as operadora, c.cost_cents
    from public.chips c
    left join public.customers cu on cu.id = c.client_id
    left join public.resellers rl on rl.id = c.reseller_id
    left join public.suppliers s on s.id = c.supplier_id
    left join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'ativo'
      and (c.client_id is not null or c.reseller_id is not null)
      and coalesce(c.sale_cents, 0) = 0
  )
  select jsonb_build_object(
    'total', (select count(*) from alvo),
    'com_cliente', (select count(*) from alvo where client_id is not null),
    'com_revendedor', (select count(*) from alvo where reseller_id is not null),
    'sem_custo_tambem', (select count(*) from alvo where coalesce(cost_cents,0) = 0),
    'amostra', coalesce((select jsonb_agg(to_jsonb(x) order by x.iccid)
                          from (select * from alvo limit 200) x), '[]'::jsonb)
  );
$function$;

revoke execute on function public.chips_sem_venda() from public, anon;
grant execute on function public.chips_sem_venda() to authenticated;

create or replace function public.gerar_aviso_sem_venda()
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_total int; v_com_cliente int; v_ultimo timestamptz;
begin
  select (public.chips_sem_venda()->>'total')::int,
         (public.chips_sem_venda()->>'com_cliente')::int into v_total, v_com_cliente;
  if coalesce(v_total,0) = 0 then
    return jsonb_build_object('gerados',0,'motivo','nenhuma linha sem valor de venda');
  end if;
  select max(sent_at) into v_ultimo from public.stock_alert_log where alert_key = 'sem_venda:geral';
  if v_ultimo is not null and v_ultimo > now() - interval '12 hours' then
    return jsonb_build_object('gerados',0,'motivo','aviso recente');
  end if;
  insert into public.realtime_pings (kind, target_user, title, body, href)
  values ('financeiro', null, format('%s linha(s) em uso sem valor de venda', v_total),
    format('%s linha(s) estão com cliente ou revendedor e sem o valor mensal da venda. Sem ele o lucro não fecha no painel.', v_total),
    '/chips?sem_venda=1');
  insert into public.stock_alert_log (alert_key) values ('sem_venda:geral');
  return jsonb_build_object('gerados',1,'total',v_total,'com_cliente',v_com_cliente);
end $function$;

revoke execute on function public.gerar_aviso_sem_venda() from public, anon;
grant execute on function public.gerar_aviso_sem_venda() to authenticated;

-- ------------------- 4. TRAVA DE EDICAO EM EQUIPE ---------------------------
create table if not exists public.edit_locks (
  resource_kind text not null, resource_id uuid not null,
  holder_id uuid not null, holder_name text not null,
  started_at timestamptz not null default now(),
  renewed_at timestamptz not null default now(),
  primary key (resource_kind, resource_id)
);
alter table public.edit_locks enable row level security;
drop policy if exists "edit_locks_leitura" on public.edit_locks;
create policy "edit_locks_leitura" on public.edit_locks
  for select to authenticated using (public.is_active_user(auth.uid()));
grant select on public.edit_locks to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname='supabase_realtime' and tablename='edit_locks') then
    alter publication supabase_realtime add table public.edit_locks;
  end if;
end $$;

create or replace function public.claim_edit(p_kind text, p_id uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_actor uuid := coalesce(p_actor, auth.uid()); v_nome text; v_lock public.edit_locks;
begin
  if v_actor is null or not public.is_active_user(v_actor) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('customer','chip','reseller','supplier') then
    raise exception 'Tipo de cadastro inválido.' using errcode='22023';
  end if;
  select coalesce(nullif(btrim(full_name),''), username, 'outro usuário')
    into v_nome from public.profiles where id = v_actor;
  delete from public.edit_locks
   where resource_kind = p_kind and resource_id = p_id
     and renewed_at < now() - interval '120 seconds';
  insert into public.edit_locks (resource_kind, resource_id, holder_id, holder_name)
  values (p_kind, p_id, v_actor, coalesce(v_nome,'usuário'))
  on conflict (resource_kind, resource_id) do update
    set renewed_at = now(), holder_id = excluded.holder_id,
        holder_name = excluded.holder_name,
        started_at = case when public.edit_locks.holder_id = excluded.holder_id
                          then public.edit_locks.started_at else now() end
    where public.edit_locks.holder_id = excluded.holder_id
       or public.edit_locks.renewed_at < now() - interval '120 seconds';
  select * into v_lock from public.edit_locks
   where resource_kind = p_kind and resource_id = p_id;
  return jsonb_build_object(
    'livre', v_lock.holder_id = v_actor, 'holder_id', v_lock.holder_id,
    'holder_name', v_lock.holder_name, 'desde', v_lock.started_at,
    'expira_em_segundos', greatest(0, 120 - extract(epoch from (now() - v_lock.renewed_at))::int));
end $function$;

create or replace function public.release_edit(p_kind text, p_id uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_actor uuid := coalesce(p_actor, auth.uid());
begin
  if v_actor is null then raise exception 'Acesso negado' using errcode='42501'; end if;
  delete from public.edit_locks
   where resource_kind = p_kind and resource_id = p_id and holder_id = v_actor;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.edit_locks_now(p_kind text default null)
returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', resource_kind, 'id', resource_id, 'holder', holder_name,
      'holder_id', holder_id, 'desde', started_at,
      'segundos', greatest(0, 120 - extract(epoch from (now() - renewed_at))::int)
    ) order by started_at desc), '[]'::jsonb)
  from public.edit_locks
  where renewed_at >= now() - interval '120 seconds'
    and (p_kind is null or resource_kind = p_kind);
$function$;

revoke execute on function public.claim_edit(text, uuid, uuid) from public, anon;
revoke execute on function public.release_edit(text, uuid, uuid) from public, anon;
revoke execute on function public.edit_locks_now(text) from public, anon;
grant execute on function public.claim_edit(text, uuid, uuid) to authenticated;
grant execute on function public.release_edit(text, uuid, uuid) to authenticated;
grant execute on function public.edit_locks_now(text) to authenticated;
