
-- Stored only at issuance. Reports before this migration cannot be reconstructed reliably.
create table public.reseller_closed_reports (
 invoice_id uuid primary key references public.reseller_invoices(id) deferrable initially deferred,
 report jsonb not null
);
alter table public.reseller_closed_reports enable row level security;
revoke all on public.reseller_closed_reports from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reseller_monthly_report(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.resellers;
  frozen jsonb;
  due date;
  v_ini date; v_fim date;
  v_os jsonb; v_linhas jsonb; v_cancel jsonb; v_mov jsonb; v_resumo jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if p_competence !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Competencia invalida. Use AAAA-MM.' using errcode='22023';
  end if;

  select i.due_date, a.report into due, frozen
  from public.reseller_invoices i left join public.reseller_closed_reports a on a.invoice_id=i.id
  where i.reseller_id=p_reseller and i.competence=p_competence;
  if frozen is not null then return frozen; end if;

  select * into r from public.resellers where id = p_reseller;
  if not found then raise exception 'Revendedor nao encontrado.' using errcode='P0002'; end if;

  v_ini := (p_competence || '-01')::date;
  v_fim := v_ini + interval '1 month';

  v_os := public.build_service_order(p_reseller, p_competence);

  select elem into v_resumo
    from jsonb_array_elements(public.reseller_lines_summary(p_reseller)) elem
    limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
           'iccid', c.iccid, 'msisdn', c.msisdn, 'imei', c.imei,
           'placa', c.vehicle_plate, 'modelo', c.vehicle_model,
           'operadora', ca.name, 'situacao', c.status,
           'custo_cents', c.cost_cents, 'venda_cents', c.sale_cents,
           'ativada_em', c.activation_date,
           'cancelada_em', c.cancellation_effective_at
         ) order by ca.name nulls last, c.vehicle_plate nulls last, c.iccid), '[]'::jsonb)
    into v_linhas
  from public.chips c left join public.carriers ca on ca.id = c.carrier_id
  where c.reseller_id = p_reseller;

  select coalesce(jsonb_agg(jsonb_build_object(
           'iccid', c.iccid, 'msisdn', c.msisdn, 'placa', c.vehicle_plate,
           'modelo', c.vehicle_model, 'operadora', ca.name,
           'tipo', coalesce(c.exit_kind,'cancelamento'),
           'quando', coalesce(c.cancellation_effective_at, c.updated_at),
           'taxa_cents', coalesce(c.cancellation_fee_cents,0)
         ) order by coalesce(c.cancellation_effective_at, c.updated_at)), '[]'::jsonb)
    into v_cancel
  from public.chips c left join public.carriers ca on ca.id = c.carrier_id
  where c.reseller_id = p_reseller
    and c.status in ('cancelado','em_cancelamento','reativacao_solicitada','descartado')
    and coalesce(c.cancellation_effective_at, c.updated_at) >= v_ini
    and coalesce(c.cancellation_effective_at, c.updated_at) < v_fim;

  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', m.kind, 'quantidade', m.quantity, 'motivo', m.reason,
           'observacao', m.notes, 'quando', m.created_at
         ) order by m.created_at), '[]'::jsonb)
    into v_mov
  from public.reseller_vehicle_movements m
  where m.reseller_id = p_reseller and m.competence = p_competence;

  return jsonb_build_object(
    'revendedor', jsonb_build_object(
      'id', r.id, 'nome', coalesce(r.trade_name, r.legal_name, r.name),
      'razao_social', r.legal_name, 'documento', r.document,
      'contato', coalesce(r.contact_name, ''), 'telefone', r.phone, 'email', r.email),
    'competencia', p_competence,
    'periodo', jsonb_build_object('de', v_ini, 'ate', (v_fim - interval '1 day')::date),
    'emissao', jsonb_build_object('data', now(),
      'empresa_nome', 'CarBlock Rastreadores',
      'empresa_email', 'financeiro@carblock.com.br'),
    'origem', case when due is null then 'previa' else 'legado' end,
    'vencimento', due, 'ordem_servico', v_os,
    'resumo_linhas', coalesce(v_resumo, '{}'::jsonb),
    'movimento_veiculos', v_mov,
    'cancelamentos', v_cancel,
    'linhas', v_linhas);
end $function$;

create function public.archive_reseller_report() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 doc jsonb;
 items jsonb;
begin
 doc:=public.reseller_monthly_report(new.reseller_id,new.competence);
 items:=doc#>'{ordem_servico,detalhe}';
 if (doc#>>'{ordem_servico,total_cents}')::int is distinct from new.total_cents
    or (items->>'veiculos_cents')::int is distinct from new.vehicles_cents
    or (items->>'chips_cents')::int is distinct from new.chips_cents
    or (items->>'servicos_cents')::int is distinct from new.services_cents
    or (items->>'cancelamentos_cents')::int is distinct from new.cancellation_cents
    or (items->>'reativacoes_cents')::int is distinct from new.reactivation_cents
    or (doc#>>'{ordem_servico,itens,0,quantidade}')::int is distinct from new.vehicles
    or (doc#>>'{ordem_servico,itens,1,quantidade}')::int is distinct from new.chip_count then
   raise exception 'Contagem e demonstrativo divergentes. Confira os itens antes de fechar.' using errcode='22023';
 end if;
 new.service_order:=doc->'ordem_servico';
 new.closed_at:=statement_timestamp();
 new.closed_by:=auth.uid();
 insert into public.reseller_closed_reports(invoice_id,report)
 values(new.id,doc||jsonb_build_object('origem','fechado','vencimento',new.due_date));
 return new;
end $$;
revoke all on function public.archive_reseller_report() from public,anon,authenticated;
create trigger archive_reseller_report before insert on public.reseller_invoices
for each row execute function public.archive_reseller_report();

CREATE OR REPLACE FUNCTION public.reseller_month_review(p_reseller uuid, p_competence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  fee_row record;
 first_day date;
 next_month date;
 detail jsonb;
 bill public.reseller_invoices;
 saved public.reseller_vehicle_counts;

 movements jsonb;
 manual bigint;
 installments bigint;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_competence is null or p_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
   raise exception 'Competência inválida' using errcode='22023';
 end if;
 first_day:=(p_competence||'-01')::date;
 next_month:=(first_day+interval '1 month')::date;
 detail:=public.reseller_detail(p_reseller,p_competence);
 select * into bill from public.reseller_invoices where reseller_id=p_reseller and competence=p_competence;
 select * into saved from public.reseller_vehicle_counts where reseller_id=p_reseller and competence=p_competence;

  select * into fee_row from public.reseller_fees(p_reseller,p_competence);
 if bill.id is null then saved:=public.refresh_open_chip_count(saved); end if;
 -- Use the owner and fee at each transition. A later transfer must not move the event.
 with history as (
   select h.chip_id,h.after_data j,h.created_at,h.new_status::text as state,
     (h.created_at at time zone 'America/Sao_Paulo')::date as recorded
   from public.chip_history h
   where h.after_data->>'reseller_id'=p_reseller::text
   and h.previous_status is distinct from h.new_status
   and (h.new_status in ('em_cancelamento','cancelado','reativacao_solicitada') or
        (h.new_status='ativo' and h.previous_status in ('cancelado','reativacao_solicitada')))
 ), events as (
   select chip_id,j,state,case state
    when 'ativo' then coalesce((j->>'reactivation_date')::date,recorded)
    when 'cancelado' then coalesce(((j->>'cancellation_effective_at')::timestamptz at time zone 'America/Sao_Paulo')::date,recorded)
    else recorded end as day from history
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'line',coalesce(j->>'msisdn',j->>'iccid','—'),'day',day,'state',state,
   'fee',case state when 'ativo' then (j->>'reactivation_fee_cents')::int
      when 'cancelado' then (j->>'cancellation_fee_cents')::int end
 ) order by day,chip_id,state),'[]'::jsonb) into movements from events where day>=first_day and day<next_month;

 select coalesce(sum(total_cents),0) into manual from public.reseller_manual_charges
 where reseller_id=p_reseller and competence=p_competence and status::text<>'cancelada';
 select coalesce(sum(i.amount_cents),0) into installments from public.reseller_installments i
 join public.reseller_installment_plans p on p.id=i.plan_id
 where p.reseller_id=p_reseller and i.due_date>=first_day and i.due_date<next_month;

 return jsonb_build_object('events',movements,'manual',manual,'installments',installments,
   'pendingCancel',(detail#>>'{chips,em_cancelamento}')::int,
   'pendingResume',(select count(*) from public.chips where reseller_id=p_reseller and status='reativacao_solicitada'),
   'source',case when bill.id is not null then 'invoice' when saved.reseller_id is not null then 'count' else 'estimate' end,
   'reactivation',coalesce(bill.reactivation_cents,fee_row.resume),
   'cancellation',case when bill.id is not null then coalesce(bill.cancellation_cents,0)
      when saved.reseller_id is not null then coalesce((saved.breakdown->>'valor_cancelamentos_cents')::int,0) else fee_row.cancel end,
   'total',coalesce(bill.total_cents,saved.calculated_cents,(detail->>'total_cents')::bigint+fee_row.cancel+fee_row.resume),
   'report',coalesce((bill.service_order->>'total_cents')::bigint,
     (public.build_service_order(p_reseller,p_competence)->>'total_cents')::bigint));
end $function$;
