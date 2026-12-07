-- Revendedores: cadastro, contrato de faixas e cobrança mensal.
--
-- Escopo (decisão do dono, 06/12/2026): este sistema apenas organiza chips
-- e soma serviços. NÃO emite nota fiscal, NÃO gera contrato e NÃO faz
-- gestão financeira — só calcula o que será cobrado do revendedor.
--
-- Regras:
--   * seis faixas fixas, valores editáveis por revendedor (nunca tabela global)
--   * cálculo progressivo; crescer nunca reduz a mensalidade
--   * mínimo mensal configurável (padrão R$ 200,00) por revendedor
--   * contagem de veículos é MANUAL, informada todo mês pelo colaborador
--   * chip M2M é cobrado por unidade, não é módulo
--   * preencher as seis faixas é obrigatório para ativar o revendedor

create table if not exists public.resellers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  document text,
  contact_name text,
  phone text,
  email text,
  notes text,
  active boolean not null default true,
  -- valores das seis faixas, em centavos, do menor para o maior
  band_cents integer[] not null default '{}',
  minimum_cents integer not null default 20000 check (minimum_cents >= 0),
  -- chip M2M: valor unitário do contrato deste revendedor
  chip_unit_cents integer not null default 0 check (chip_unit_cents >= 0),
  revision integer not null default 1,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resellers_bands_len check (array_length(band_cents, 1) is null or array_length(band_cents, 1) = 6),
  constraint resellers_bands_positive check (array_position(band_cents, null) is null),
  constraint resellers_bands_non_negative check (0 <= all(band_cents))
);

comment on table public.resellers is
  'Revendedores da CarBlock. Cada um tem as suas faixas de preço; não existe tabela global.';

-- Módulos e serviços adicionais contratados. Valor fixo mensal.
create table if not exists public.reseller_charges (
  id uuid primary key default gen_random_uuid(),
  reseller_id uuid not null references public.resellers(id) on delete cascade,
  key text not null,
  label text not null,
  kind text not null check (kind in ('modulo','servico')),
  quantity integer not null default 0 check (quantity >= 0),
  unit_cents integer not null default 0 check (unit_cents >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reseller_id, key)
);

comment on table public.reseller_charges is
  'Módulos (Financeiro, Notas fiscais) e serviços adicionais contratados por revendedor. Valor fixo mensal.';

-- Contagem mensal de veículos: informada manualmente pelo colaborador.
create table if not exists public.reseller_vehicle_counts (
  id uuid primary key default gen_random_uuid(),
  reseller_id uuid not null references public.resellers(id) on delete cascade,
  competence text not null check (competence ~ '^\d{4}-\d{2}$'),
  vehicles integer not null check (vehicles >= 0),
  chip_count integer not null default 0 check (chip_count >= 0),
  calculated_cents integer not null default 0 check (calculated_cents >= 0),
  breakdown jsonb,
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (reseller_id, competence)
);

comment on table public.reseller_vehicle_counts is
  'Contagem manual mensal de veículos por revendedor, com o valor calculado naquela competência.';

create index if not exists reseller_charges_reseller_idx on public.reseller_charges (reseller_id);
create index if not exists reseller_counts_reseller_idx on public.reseller_vehicle_counts (reseller_id, competence desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.resellers enable row level security;
alter table public.reseller_charges enable row level security;
alter table public.reseller_vehicle_counts enable row level security;

drop policy if exists resellers_read on public.resellers;
create policy resellers_read on public.resellers
  for select to authenticated using (public.is_active_user(auth.uid()));

drop policy if exists reseller_charges_read on public.reseller_charges;
create policy reseller_charges_read on public.reseller_charges
  for select to authenticated using (public.is_active_user(auth.uid()));

drop policy if exists reseller_counts_read on public.reseller_vehicle_counts;
create policy reseller_counts_read on public.reseller_vehicle_counts
  for select to authenticated using (public.is_active_user(auth.uid()));

-- Escrita só pelas funções abaixo (SECURITY DEFINER), que validam perfil e auditam.
revoke insert, update, delete on public.resellers from authenticated, anon;
revoke insert, update, delete on public.reseller_charges from authenticated, anon;
revoke insert, update, delete on public.reseller_vehicle_counts from authenticated, anon;
grant select on public.resellers to authenticated;
grant select on public.reseller_charges to authenticated;
grant select on public.reseller_vehicle_counts to authenticated;

-- ---------------------------------------------------------------------------
-- Cálculo progressivo no banco, espelhando src/lib/reseller-calculator.ts
-- ---------------------------------------------------------------------------
create or replace function public.reseller_vehicles_subtotal(
  p_vehicles integer,
  p_band_cents integer[]
)
returns integer
language plpgsql
immutable
as $$
declare
  limites constant integer[] := array[50, 100, 200, 500, 800];
  v_total integer := 0;
  v_inicio integer := 0;
  v_fim integer;
  v_na_faixa integer;
  i integer;
begin
  if array_length(p_band_cents, 1) is distinct from 6 then
    raise exception 'Informe o valor das seis faixas.' using errcode = '22023';
  end if;

  for i in 1..6 loop
    if i <= 5 then
      v_fim := least(greatest(p_vehicles, 0), limites[i]);
    else
      v_fim := greatest(p_vehicles, 0);
    end if;

    v_na_faixa := v_fim - v_inicio;
    if v_na_faixa > 0 then
      v_total := v_total + v_na_faixa * p_band_cents[i];
    end if;

    if v_fim > v_inicio then
      v_inicio := v_fim;
    end if;

    exit when greatest(p_vehicles, 0) <= v_fim;
  end loop;

  return v_total;
end $$;

comment on function public.reseller_vehicles_subtotal(integer, integer[]) is
  'Soma progressiva das seis faixas. Cada faixa cobra apenas os veículos nela.';

-- ---------------------------------------------------------------------------
-- Cadastro do revendedor (cria ou edita)
-- ---------------------------------------------------------------------------
create or replace function public.save_reseller(
  p_id uuid,
  p_revision integer,
  p_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid := p_id;
  v_bandas integer[];
  v_ativo boolean := coalesce((p_data ->> 'active')::boolean, true);
begin
  if not public.is_active_user(v_user) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  v_bandas := array(
    select (jsonb_array_elements_text(p_data -> 'band_cents'))::integer
  );

  if v_ativo and coalesce(array_length(v_bandas, 1), 0) <> 6 then
    raise exception 'Preencha o valor das seis faixas antes de ativar o revendedor.'
      using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.resellers (
      name, document, contact_name, phone, email, notes, active,
      band_cents, minimum_cents, chip_unit_cents, created_by, updated_by
    ) values (
      p_data ->> 'name',
      nullif(p_data ->> 'document', ''),
      nullif(p_data ->> 'contact_name', ''),
      nullif(p_data ->> 'phone', ''),
      nullif(p_data ->> 'email', ''),
      nullif(p_data ->> 'notes', ''),
      v_ativo,
      coalesce(v_bandas, '{}'),
      coalesce((p_data ->> 'minimum_cents')::integer, 20000),
      coalesce((p_data ->> 'chip_unit_cents')::integer, 0),
      v_user, v_user
    )
    returning id into v_id;
  else
    update public.resellers r set
      name = p_data ->> 'name',
      document = nullif(p_data ->> 'document', ''),
      contact_name = nullif(p_data ->> 'contact_name', ''),
      phone = nullif(p_data ->> 'phone', ''),
      email = nullif(p_data ->> 'email', ''),
      notes = nullif(p_data ->> 'notes', ''),
      active = v_ativo,
      band_cents = coalesce(v_bandas, r.band_cents),
      minimum_cents = coalesce((p_data ->> 'minimum_cents')::integer, r.minimum_cents),
      chip_unit_cents = coalesce((p_data ->> 'chip_unit_cents')::integer, r.chip_unit_cents),
      revision = r.revision + 1,
      updated_by = v_user,
      updated_at = now()
    where r.id = v_id
      and r.revision = p_revision;

    if not found then
      raise exception 'Revendedor alterado por outro usuário. Atualize a tela.'
        using errcode = '40001';
    end if;
  end if;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Registro da contagem mensal + cálculo
-- ---------------------------------------------------------------------------
create or replace function public.save_reseller_count(
  p_reseller uuid,
  p_competence text,
  p_vehicles integer,
  p_chip_count integer,
  p_notes text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_rev public.resellers;
  v_subtotal integer;
  v_modulos integer;
  v_chips integer;
  v_bruto integer;
  v_total integer;
begin
  if not public.is_active_user(v_user) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  if p_competence !~ '^\d{4}-\d{2}$' then
    raise exception 'Competência inválida.' using errcode = '22023';
  end if;

  select * into v_rev from public.resellers where id = p_reseller;
  if not found then
    raise exception 'Revendedor não encontrado.' using errcode = 'P0002';
  end if;

  v_subtotal := public.reseller_vehicles_subtotal(p_vehicles, v_rev.band_cents);
  v_subtotal := greatest(v_subtotal, v_rev.minimum_cents);

  select coalesce(sum(quantity * unit_cents), 0) into v_modulos
    from public.reseller_charges
   where reseller_id = p_reseller and active;

  v_chips := greatest(coalesce(p_chip_count, 0), 0) * v_rev.chip_unit_cents;
  v_bruto := v_subtotal + v_modulos + v_chips;
  v_total := greatest(v_bruto, 0);

  insert into public.reseller_vehicle_counts (
    reseller_id, competence, vehicles, chip_count, calculated_cents, breakdown, notes, created_by
  ) values (
    p_reseller, p_competence, greatest(p_vehicles, 0), greatest(coalesce(p_chip_count, 0), 0),
    v_total,
    jsonb_build_object(
      'vehicles_subtotal_cents', v_subtotal,
      'minimum_cents', v_rev.minimum_cents,
      'charges_cents', v_modulos,
      'chips_cents', v_chips,
      'band_cents', to_jsonb(v_rev.band_cents)
    ),
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_user
  )
  on conflict (reseller_id, competence) do update set
    vehicles = excluded.vehicles,
    chip_count = excluded.chip_count,
    calculated_cents = excluded.calculated_cents,
    breakdown = excluded.breakdown,
    notes = excluded.notes;

  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- Simulação sem gravar: para o colaborador conferir antes de lançar
-- ---------------------------------------------------------------------------
create or replace function public.preview_reseller_count(
  p_reseller uuid,
  p_vehicles integer,
  p_chip_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_rev public.resellers;
  v_subtotal integer;
  v_modulos integer;
  v_chips integer;
begin
  if not public.is_active_user(v_user) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  select * into v_rev from public.resellers where id = p_reseller;
  if not found then
    raise exception 'Revendedor não encontrado.' using errcode = 'P0002';
  end if;

  v_subtotal := public.reseller_vehicles_subtotal(p_vehicles, v_rev.band_cents);
  v_subtotal := greatest(v_subtotal, v_rev.minimum_cents);

  select coalesce(sum(quantity * unit_cents), 0) into v_modulos
    from public.reseller_charges
   where reseller_id = p_reseller and active;

  v_chips := greatest(coalesce(p_chip_count, 0), 0) * v_rev.chip_unit_cents;

  return jsonb_build_object(
    'vehicles', greatest(p_vehicles, 0),
    'vehicles_subtotal_cents', v_subtotal,
    'minimum_applied', public.reseller_vehicles_subtotal(p_vehicles, v_rev.band_cents) < v_rev.minimum_cents,
    'charges_cents', v_modulos,
    'chips_cents', v_chips,
    'total_cents', v_subtotal + v_modulos + v_chips
  );
end $$;

grant execute on function public.save_reseller(uuid, integer, jsonb) to authenticated;
grant execute on function public.save_reseller_count(uuid, text, integer, integer, text) to authenticated;
grant execute on function public.preview_reseller_count(uuid, integer, integer) to authenticated;
