-- Reajuste em massa por operadora (15/12/2026)
--
-- Por que existe: `price_chips_bulk` só sabe DEFINIR um valor (aplicar fixo).
-- Reajustar é outra coisa: parte do valor que a linha já tem e aplica um
-- percentual, ou troca por um valor novo, guardando de onde veio. E o dono
-- precisa ver o impacto ANTES, e saber depois quando cada preço mudou.
--
-- Duas funcoes:
--   price_raise_preview(p_data) -> simula, nao grava.
--   price_raise_apply(p_data)   -> grava, usando o mesmo recorte do preview,
--                                  e registra o historico em chip_price_changes.
--
-- O recorte (recorte jsonb) e SEMPRE o mesmo nos dois:
--   supplier_id, carrier_id, status, apenas_sem_valor,
--   so_onde_cents  (aplicar somente onde o valor atual e exatamente este),
--   onde            ('custo' | 'venda' | 'ambos')

/* ------------------------------------------------------------------ */
/* Historico de alteracao de preco                                     */
/* ------------------------------------------------------------------ */

create table if not exists public.chip_price_changes (
  id           bigserial primary key,
  chip_id      uuid not null references public.chips(id) on delete cascade,
  campo        text not null check (campo in ('custo','venda')),
  de_cents     integer,
  para_cents   integer not null,
  modo         text not null check (modo in ('percentual','fixo')),
  percentual   numeric(7,2),
  motivo       text,
  actor_id     uuid not null,
  created_at   timestamptz not null default now()
);

create index if not exists chip_price_changes_chip_idx
  on public.chip_price_changes (chip_id, created_at desc);

alter table public.chip_price_changes enable row level security;

drop policy if exists chip_price_changes_read on public.chip_price_changes;
create policy chip_price_changes_read on public.chip_price_changes
  for select to authenticated
  using (public.is_active_user(auth.uid()));

-- so leitura pela tela; a escrita e feita apenas pela RPC (definer)
revoke all on public.chip_price_changes from anon, authenticated;
grant select on public.chip_price_changes to authenticated;
revoke all on sequence public.chip_price_changes_id_seq from anon, authenticated;

/* ------------------------------------------------------------------ */
/* Recorte compartilhado: monta a lista de chips alvo                  */
/* ------------------------------------------------------------------ */

create or replace function public.price_raise_targets(p_data jsonb)
returns table (id uuid, cost_cents integer, sale_cents integer)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_sup    uuid    := nullif(p_data ->> 'supplier_id', '')::uuid;
  v_car    uuid    := nullif(p_data ->> 'carrier_id', '')::uuid;
  v_status text    := nullif(p_data ->> 'status', '');
  v_so_vazios boolean := coalesce((p_data ->> 'apenas_sem_valor')::boolean, false);
  v_so_onde integer := nullif(p_data ->> 'so_onde_cents', '')::integer;
  v_onde   text    := coalesce(nullif(p_data ->> 'onde', ''), 'ambos');
begin
  if v_onde not in ('custo','venda','ambos') then
    raise exception 'Escolha reajustar o custo, a venda ou os dois.' using errcode='22023';
  end if;

  return query
    select c.id, c.cost_cents, c.sale_cents
    from public.chips c
    where (v_sup is null or c.supplier_id = v_sup)
      and (v_car is null or c.carrier_id = v_car)
      and (v_status is null or c.status::text = v_status)
      and (not v_so_vazios
           or (case when v_onde in ('custo','ambos') then c.cost_cents is null else true end
           and case when v_onde in ('venda','ambos') then c.sale_cents is null else true end))
      -- "so onde o valor atual e este": util para repassar um reajuste de
      -- fornecedor sem tocar em quem teve preco negociado
      and (v_so_onde is null
           or (v_onde in ('custo','ambos') and c.cost_cents = v_so_onde)
           or (v_onde in ('venda','ambos') and c.sale_cents = v_so_onde));
end $function$;

/* ------------------------------------------------------------------ */
/* Calculo do novo valor                                              */
/* ------------------------------------------------------------------ */

create or replace function public.price_raise_value(
  p_atual integer, p_modo text, p_percentual numeric, p_valor integer
) returns integer
language plpgsql
immutable
as $function$
declare v_novo integer;
begin
  if p_modo = 'percentual' then
    if p_atual is null then
      -- percentual sobre linha sem valor nao tem de onde partir
      return null;
    end if;
    -- arredonda para centavo, meio para cima
    v_novo := round(p_atual * (1 + coalesce(p_percentual, 0) / 100.0));
  elsif p_modo = 'fixo' then
    v_novo := p_valor;
  else
    raise exception 'Modo de reajuste invalido.' using errcode='22023';
  end if;

  if v_novo is null then return null; end if;
  if v_novo < 0 then
    raise exception 'O reajuste deixaria o valor negativo.' using errcode='22023';
  end if;
  if v_novo > 10000000 then
    raise exception 'Valor acima do limite (R$ 100.000,00).' using errcode='22023';
  end if;
  return v_novo;
end $function$;

/* ------------------------------------------------------------------ */
/* Previa: nao grava nada                                             */
/* ------------------------------------------------------------------ */

create or replace function public.price_raise_preview(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_modo       text    := coalesce(nullif(p_data ->> 'modo', ''), 'percentual');
  v_percentual numeric := nullif(p_data ->> 'percentual', '')::numeric;
  v_valor      integer := nullif(p_data ->> 'valor_cents', '')::integer;
  v_onde       text    := coalesce(nullif(p_data ->> 'onde', ''), 'ambos');
  v_r          jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if v_modo not in ('percentual','fixo') then
    raise exception 'Escolha reajuste por percentual ou valor fixo.' using errcode='22023';
  end if;
  if v_modo = 'percentual' and (v_percentual is null or v_percentual = 0) then
    raise exception 'Informe o percentual do reajuste.' using errcode='22023';
  end if;
  if v_modo = 'percentual' and v_percentual <= -100 then
    raise exception 'O percentual nao pode reduzir o valor a zero.' using errcode='22023';
  end if;
  if v_modo = 'fixo' and (v_valor is null or v_valor < 0) then
    raise exception 'Informe o novo valor.' using errcode='22023';
  end if;

  with alvo as (select * from public.price_raise_targets(p_data)),
  calc as (
    select a.id, a.cost_cents, a.sale_cents,
           case when v_onde in ('custo','ambos')
                then public.price_raise_value(a.cost_cents, v_modo, v_percentual, v_valor) end as novo_custo,
           case when v_onde in ('venda','ambos')
                then public.price_raise_value(a.sale_cents, v_modo, v_percentual, v_valor) end as nova_venda
    from alvo a
  ),
  muda as (
    select * from calc
    where (novo_custo is distinct from cost_cents and novo_custo is not null)
       or (nova_venda is distinct from sale_cents and nova_venda is not null)
  )
  select jsonb_build_object(
    'linhas_no_recorte', (select count(*) from calc),
    'linhas_a_mudar',    (select count(*) from muda),
    'sem_valor_para_percentual', (select count(*) from calc
        where v_modo = 'percentual'
          and ((v_onde in ('custo','ambos') and cost_cents is null)
            or (v_onde in ('venda','ambos') and sale_cents is null))),
    'custo_atual_cents',  (select coalesce(sum(cost_cents),0) from muda),
    'custo_novo_cents',   (select coalesce(sum(coalesce(novo_custo, cost_cents)),0) from muda),
    'venda_atual_cents',  (select coalesce(sum(sale_cents),0) from muda),
    'venda_novo_cents',   (select coalesce(sum(coalesce(nova_venda, sale_cents)),0) from muda),
    'amostra', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select c.iccid, coalesce(ca.name,'Sem operadora') as operadora,
               c.cost_cents, m.novo_custo, c.sale_cents, m.nova_venda
        from muda m join public.chips c on c.id = m.id
        left join public.carriers ca on ca.id = c.carrier_id
        order by c.iccid limit 8) x)
  ) into v_r;

  return v_r;
end $function$;

/* ------------------------------------------------------------------ */
/* Aplicacao                                                          */
/* ------------------------------------------------------------------ */

create or replace function public.price_raise_apply(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid        uuid    := auth.uid();
  v_modo       text    := coalesce(nullif(p_data ->> 'modo', ''), 'percentual');
  v_percentual numeric := nullif(p_data ->> 'percentual', '')::numeric;
  v_valor      integer := nullif(p_data ->> 'valor_cents', '')::integer;
  v_onde       text    := coalesce(nullif(p_data ->> 'onde', ''), 'ambos');
  v_motivo     text    := nullif(btrim(coalesce(p_data ->> 'motivo','')), '');
  v_n          integer := 0;
begin
  if v_uid is null or not public.is_active_admin(v_uid) then
    raise exception 'Apenas administradores reajustam precos.' using errcode='42501';
  end if;
  if v_modo not in ('percentual','fixo') then
    raise exception 'Escolha reajuste por percentual ou valor fixo.' using errcode='22023';
  end if;
  if v_modo = 'percentual' and (v_percentual is null or v_percentual = 0) then
    raise exception 'Informe o percentual do reajuste.' using errcode='22023';
  end if;
  if v_modo = 'fixo' and (v_valor is null or v_valor < 0) then
    raise exception 'Informe o novo valor.' using errcode='22023';
  end if;

  perform set_config('app.chip_action', 'chip_editado', true);

  with alvo as (select * from public.price_raise_targets(p_data)),
  calc as (
    select a.id, a.cost_cents, a.sale_cents,
           case when v_onde in ('custo','ambos')
                then public.price_raise_value(a.cost_cents, v_modo, v_percentual, v_valor) end as novo_custo,
           case when v_onde in ('venda','ambos')
                then public.price_raise_value(a.sale_cents, v_modo, v_percentual, v_valor) end as nova_venda
    from alvo a
  ),
  muda as (
    select * from calc
    where (novo_custo is distinct from cost_cents and novo_custo is not null)
       or (nova_venda is distinct from sale_cents and nova_venda is not null)
  ),
  -- guarda de onde veio, linha por linha, antes de trocar
  hist as (
    insert into public.chip_price_changes
      (chip_id, campo, de_cents, para_cents, modo, percentual, motivo, actor_id)
    select m.id, 'custo', m.cost_cents, m.novo_custo, v_modo, v_percentual, v_motivo, v_uid
      from muda m where m.novo_custo is not null and m.novo_custo is distinct from m.cost_cents
    union all
    select m.id, 'venda', m.sale_cents, m.nova_venda, v_modo, v_percentual, v_motivo, v_uid
      from muda m where m.nova_venda is not null and m.nova_venda is distinct from m.sale_cents
    returning chip_id
  )
  update public.chips c set
    cost_cents = coalesce(m.novo_custo, c.cost_cents),
    sale_cents = coalesce(m.nova_venda, c.sale_cents),
    updated_by = v_uid,
    updated_at = now()
  from muda m
  where c.id = m.id;

  get diagnostics v_n = row_count;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
  values (v_uid, 'precos_reajustados', 'chips', null,
          jsonb_build_object('linhas', v_n, 'modo', v_modo, 'percentual', v_percentual,
                             'valor_cents', v_valor, 'onde', v_onde, 'motivo', v_motivo,
                             'recorte', p_data));

  perform set_config('app.chip_action', '', true);

  return jsonb_build_object('ok', true, 'linhas', v_n);
end $function$;

/* ------------------------------------------------------------------ */
/* Permissoes: fecha PUBLIC e anon (o anon herda de PUBLIC)            */
/* ------------------------------------------------------------------ */

revoke all on function public.price_raise_targets(jsonb) from public, anon, authenticated;
revoke all on function public.price_raise_value(integer, text, numeric, integer) from public, anon, authenticated;
revoke all on function public.price_raise_preview(jsonb) from public, anon, authenticated;
revoke all on function public.price_raise_apply(jsonb) from public, anon, authenticated;

grant execute on function public.price_raise_preview(jsonb) to authenticated;
grant execute on function public.price_raise_apply(jsonb) to authenticated;

/* ------------------------------------------------------------------ */
/* Historico exposto por RPC (a tabela nova nao esta em types.ts)      */
/* ------------------------------------------------------------------ */

create or replace function public.chip_price_history(p_limit integer default 50)
returns jsonb
language plpgsql security definer set search_path = public
as $function$
declare v jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v
  from (
    select h.id, h.campo, h.de_cents, h.para_cents, h.modo, h.percentual, h.motivo,
           h.created_at, c.iccid
    from public.chip_price_changes h
    join public.chips c on c.id = h.chip_id
    order by h.created_at desc
    limit least(greatest(coalesce(p_limit,50),1),200)
  ) x;
  return v;
end $function$;

revoke all on function public.chip_price_history(integer) from public, anon;
grant execute on function public.chip_price_history(integer) to authenticated;
