-- Conferir o cancelamento sem trocar de aba (19/12/2026, pedido do dono).
--
-- 1) linhas_em_cancelamento passa a trazer revisão, datas e a chave do aviso,
--    para a aba de Cancelamentos abrir o mesmo diálogo de conferência.
-- 2) conference_check apaga o ack do aviso: conferido, o alerta daquela linha
--    sai do sino de vez.
create or replace function public.linhas_em_cancelamento(p_limite integer default 500)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_agora timestamptz := now();
  v_ref timestamptz := now() - interval '14 days';
  v_janela interval;
  v_res jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  v_janela := public.business_deadline(v_ref, 72) - v_ref;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'iccid', x.iccid, 'msisdn', x.msisdn,
      'fornecedor', x.fornecedor, 'operadora', x.operadora,
      'sent_at', x.cancellation_sent_at,
      'conferir_em', x.cancellation_sent_at + v_janela,
      'ja_podia_conferir', (x.cancellation_sent_at is not null
                            and (v_agora - x.cancellation_sent_at) > v_janela),
      'dias_esperando', greatest(0, extract(day from v_agora - x.cancellation_sent_at)::int),
      'revision', x.revision,
      'purchase_date', x.purchase_date,
      'activation_date', x.activation_date,
      'activation_deadline', x.activation_deadline,
      'status', x.status,
      'alert_key', 'conferencia:' || x.id::text
    ) order by x.cancellation_sent_at, x.iccid), '[]'::jsonb)
  into v_res
  from (
    select c.id, c.iccid, c.msisdn, c.cancellation_sent_at, c.revision,
           c.purchase_date, c.activation_date, c.activation_deadline, c.status,
           s.company_name as fornecedor, ca.name as operadora
    from public.chips c
    join public.suppliers s on s.id = c.supplier_id
    join public.carriers ca on ca.id = c.carrier_id
    where c.status = 'em_cancelamento'
    order by c.cancellation_sent_at, c.iccid
    limit greatest(1, least(2000, p_limite))
  ) x;

  return v_res;
end $function$;
