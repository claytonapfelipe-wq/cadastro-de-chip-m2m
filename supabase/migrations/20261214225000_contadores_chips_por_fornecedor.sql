-- ============================================================================
-- Contadores de chips por fornecedor
--
-- A tela de Fornecedores passa a mostrar, em cada fornecedor, quantos chips
-- ele tem — e, ao abrir o cadastro, o mesmo número aberto por operadora.
--
-- A contagem é sempre AO VIVO, direto de `chips`. Não existe tabela de totais
-- congelados: chip que entra por importação, cadastro manual ou SQL muda o
-- número na hora, sem ninguém precisar "atualizar o contador".
--
-- A quebra por operadora é feita em DUAS etapas (contar, depois juntar em
-- jsonb). Contar dentro do jsonb_agg dá "aggregate function calls cannot be
-- nested" — foi o erro que esta migração levou para acertar.
--
-- As duas funções têm o mesmo nome e número de argumentos diferente, então o
-- Postgres não confunde uma com a outra (não há "could not choose the best
-- candidate" aqui: uma leva 0 argumentos, a outra leva p_supplier_id).
-- ============================================================================

create or replace function public.chips_por_fornecedor()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with resumo as (
    select s.id, s.company_name,
      count(c.id) as total,
      count(c.id) filter (where c.status = 'ativo') as ativo,
      count(c.id) filter (where c.status = 'ativo'
        and c.client_id is null and c.reseller_id is null) as disponivel,
      count(c.id) filter (where c.status = 'aguardando_ativacao') as aguardando,
      count(c.id) filter (where c.status = 'em_cancelamento') as em_cancelamento,
      count(c.id) filter (where c.status = 'cancelado') as cancelado,
      count(c.id) filter (where c.status = 'inativo') as inativo,
      count(c.id) filter (where c.status = 'descartado') as descartado
    from public.suppliers s
    left join public.chips c on c.supplier_id = s.id
    group by s.id, s.company_name
  ),
  contagem as (
    select c.supplier_id, ca.id as carrier_id, ca.name as carrier_name,
      count(*) as total,
      count(*) filter (where c.status = 'ativo') as ativo,
      count(*) filter (where c.status = 'ativo'
        and c.client_id is null and c.reseller_id is null) as disponivel,
      count(*) filter (where c.status = 'aguardando_ativacao') as aguardando,
      count(*) filter (where c.status = 'cancelado') as cancelado
    from public.chips c
    join public.carriers ca on ca.id = c.carrier_id
    where c.supplier_id is not null
    group by c.supplier_id, ca.id, ca.name
  ),
  por_operadora as (
    select supplier_id, jsonb_agg(jsonb_build_object(
        'carrier_id', carrier_id,
        'carrier_name', carrier_name,
        'total', total,
        'ativo', ativo,
        'disponivel', disponivel,
        'aguardando', aguardando,
        'cancelado', cancelado
      ) order by carrier_name) as operadoras
    from contagem
    group by supplier_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'supplier_id', r.id,
      'company_name', r.company_name,
      'total', r.total,
      'ativo', r.ativo,
      'disponivel', r.disponivel,
      'aguardando', r.aguardando,
      'em_cancelamento', r.em_cancelamento,
      'cancelado', r.cancelado,
      'inativo', r.inativo,
      'descartado', r.descartado,
      'operadoras', coalesce(o.operadoras, '[]'::jsonb)
    ) order by r.company_name), '[]'::jsonb)
  from resumo r
  left join por_operadora o on o.supplier_id = r.id;
$function$;

revoke execute on function public.chips_por_fornecedor() from public, anon;
grant execute on function public.chips_por_fornecedor() to authenticated;

create or replace function public.chips_por_fornecedor(p_supplier_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with resumo as (
    select
      count(*) as total,
      count(*) filter (where c.status = 'ativo') as ativo,
      count(*) filter (where c.status = 'ativo'
        and c.client_id is null and c.reseller_id is null) as disponivel,
      count(*) filter (where c.status = 'aguardando_ativacao') as aguardando,
      count(*) filter (where c.status = 'em_cancelamento') as em_cancelamento,
      count(*) filter (where c.status = 'cancelado') as cancelado,
      count(*) filter (where c.status = 'inativo') as inativo,
      count(*) filter (where c.status = 'descartado') as descartado,
      count(*) filter (where c.client_id is not null) as com_cliente,
      count(*) filter (where c.reseller_id is not null) as com_revendedor,
      count(*) filter (where c.imei is null) as sem_imei,
      count(*) filter (where c.cost_cents is null) as sem_custo,
      coalesce(sum(c.cost_cents) filter (
        where c.status in ('ativo','aguardando_ativacao')), 0) as custo_mes_cents
    from public.chips c
    where c.supplier_id = p_supplier_id
  ),
  contagem as (
    select ca.id as carrier_id, ca.name as carrier_name,
      count(*) as total,
      count(*) filter (where c.status = 'ativo') as ativo,
      count(*) filter (where c.status = 'ativo'
        and c.client_id is null and c.reseller_id is null) as disponivel,
      count(*) filter (where c.status = 'aguardando_ativacao') as aguardando,
      count(*) filter (where c.status = 'em_cancelamento') as em_cancelamento,
      count(*) filter (where c.status = 'cancelado') as cancelado,
      count(*) filter (where c.status = 'inativo') as inativo,
      count(*) filter (where c.status = 'descartado') as descartado
    from public.chips c
    join public.carriers ca on ca.id = c.carrier_id
    where c.supplier_id = p_supplier_id
    group by ca.id, ca.name
  ),
  por_operadora as (
    select jsonb_agg(jsonb_build_object(
        'carrier_id', carrier_id,
        'carrier_name', carrier_name,
        'total', total,
        'ativo', ativo,
        'disponivel', disponivel,
        'aguardando', aguardando,
        'em_cancelamento', em_cancelamento,
        'cancelado', cancelado,
        'inativo', inativo,
        'descartado', descartado
      ) order by carrier_name) as operadoras
    from contagem
  )
  select jsonb_build_object(
    'supplier_id', p_supplier_id,
    'company_name', (select company_name from public.suppliers where id = p_supplier_id),
    'total', r.total,
    'ativo', r.ativo,
    'disponivel', r.disponivel,
    'aguardando', r.aguardando,
    'em_cancelamento', r.em_cancelamento,
    'cancelado', r.cancelado,
    'inativo', r.inativo,
    'descartado', r.descartado,
    'com_cliente', r.com_cliente,
    'com_revendedor', r.com_revendedor,
    'sem_imei', r.sem_imei,
    'sem_custo', r.sem_custo,
    'custo_mes_cents', r.custo_mes_cents,
    'operadoras', coalesce((select operadoras from por_operadora), '[]'::jsonb)
  )
  from resumo r;
$function$;

revoke execute on function public.chips_por_fornecedor(uuid) from public, anon;
grant execute on function public.chips_por_fornecedor(uuid) to authenticated;
