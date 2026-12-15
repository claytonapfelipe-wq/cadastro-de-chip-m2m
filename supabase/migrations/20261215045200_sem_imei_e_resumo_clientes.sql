-- ============================================================================
-- Filtro "sem IMEI" na lista de chips + resumo de clientes
--
-- O Clayton preenche o IMEI conforme vincula cada chip ao cliente. Não havia
-- como achar o que falta: a única saída era abrir a lista inteira.
--
-- O filtro entra como `sem_imei` no p_filter, no mesmo formato dos outros.
-- Sem o campo, nada muda — é só mais um AND que fica verdadeiro.
--
-- Feito por substituição da definição existente, em vez de reescrever a
-- função inteira: list_chips é longa e tem regras de busca que não podem se
-- perder numa reescrita manual.
-- ============================================================================

do $$
declare d text; antes text;
begin
  select pg_get_functiondef(p.oid) into d
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'list_chips';

  if d is null then
    raise exception 'list_chips não encontrada.';
  end if;

  if position('sem_imei' in d) > 0 then
    raise notice 'filtro sem_imei já existe; nada a fazer';
    return;
  end if;

  antes := '  AND (nullif(p_filter->>''supplier'','''') IS NULL OR c.supplier_id::text=p_filter->>''supplier'')';

  if position(antes in d) = 0 then
    raise exception 'Trecho de âncora não encontrado em list_chips; nada foi alterado.';
  end if;

  d := replace(d, antes, antes ||
    E'\n  AND (coalesce(p_filter->>''sem_imei'','''') <> ''true'' OR c.imei IS NULL OR btrim(c.imei) = '''')');

  execute d;
end $$;

-- ----------------------------------------------------------------------------
-- Resumo de clientes para os cartões do topo da tela
-- ----------------------------------------------------------------------------

create or replace function public.clientes_resumo()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'total', count(*),
    'ativos', count(*) filter (where c.active),
    'com_chip', count(*) filter (where exists (
      select 1 from public.chips ch where ch.client_id = c.id)),
    'sem_chip', count(*) filter (where not exists (
      select 1 from public.chips ch where ch.client_id = c.id)),
    'novos_mes', count(*) filter (where c.created_at >= date_trunc('month', now()))
  )
  from public.customers c;
$function$;

revoke execute on function public.clientes_resumo() from public, anon;
grant execute on function public.clientes_resumo() to authenticated;
