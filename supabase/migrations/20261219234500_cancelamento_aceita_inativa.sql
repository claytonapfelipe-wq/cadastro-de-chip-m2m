-- Busca do cancelamento: TODA linha que ainda pode ser cancelada (19/12/2026).
-- Inclui a INATIVA, que é a que mais precisa ser cancelada no fornecedor.
create or replace function public.cancellation_candidates(p_data jsonb default '{}'::jsonb)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'iccid', c.iccid, 'msisdn', c.msisdn,
    'carrier_id', c.carrier_id, 'carrier_name', ca.name,
    'supplier_id', c.supplier_id, 'supplier_name', s.company_name,
    'status', c.status, 'activation_date', c.activation_date,
    'holder_name', public.chip_holder_label(c.client_id, c.reseller_id),
    'available', (c.client_id is null and c.reseller_id is null)
  ) order by s.company_name, ca.name, coalesce(c.msisdn, c.iccid)), '[]'::jsonb)
  from public.chips c
  join public.suppliers s on s.id = c.supplier_id
  join public.carriers ca on ca.id = c.carrier_id
  where public.is_active_user(auth.uid())
    and c.status in ('ativo','aguardando_ativacao','inativo')
    and (p_data->>'supplier' is null or p_data->>'supplier' = '' or c.supplier_id = (p_data->>'supplier')::uuid)
    and (p_data->>'carrier' is null or p_data->>'carrier' = '' or c.carrier_id = (p_data->>'carrier')::uuid)
    and (nullif(p_data->>'q','') is null
         or c.iccid ilike '%'||(p_data->>'q')||'%'
         or coalesce(c.msisdn,'') ilike '%'||(p_data->>'q')||'%')
$function$;

revoke execute on function public.cancellation_candidates(jsonb) from public;
revoke execute on function public.cancellation_candidates(jsonb) from anon;
grant execute on function public.cancellation_candidates(jsonb) to authenticated;
