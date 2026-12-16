-- Relatório mensal do revendedor (15/12/2026)
--
-- O dono fecha a contagem entre o dia 8 e o 15 e precisa entregar ao cliente
-- uma "ordem de serviço" do mês: quantas placas entraram/saíram, quantos chips
-- por situação, o que foi cancelado, os serviços contratados e o detalhe de
-- cada linha (ICCID, IMEI, placa). O mesmo documento serve de conferência para
-- o cliente e de base para a cobrança.
--
-- Três peças:
--   reseller_lines_summary    -> quadro por revendedor (ativas/aguardando/canceladas)
--   reseller_cancellations    -> cancelamentos que caem na competência
--   reseller_monthly_report   -> o relatório inteiro, em um jsonb
--   send_reseller_report_email-> envia o relatório com o PDF anexado
--
-- A conta da ordem de serviço NÃO é reescrita aqui: vem do build_service_order,
-- que já fecha a fatura. Assim o papel do cliente e a fatura nunca divergem.

/* ------------------------------------------------------------------ */
/* Quadro de linhas por revendedor                                     */
/* ------------------------------------------------------------------ */

create or replace function public.reseller_lines_summary(p_reseller uuid default null)
returns jsonb language plpgsql security definer set search_path = public
as $function$
declare v jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by x.nome), '[]'::jsonb) into v
  from (
    select r.id, coalesce(r.trade_name, r.legal_name, r.name) as nome,
           r.active,
           count(c.id) as total,
           count(c.id) filter (where c.status = 'ativo') as ativas,
           count(c.id) filter (where c.status = 'aguardando_ativacao') as aguardando,
           count(c.id) filter (where c.status = 'em_cancelamento') as em_cancelamento,
           count(c.id) filter (where c.status = 'cancelado') as canceladas,
           count(c.id) filter (where c.status = 'reativacao_solicitada') as reativacao,
           count(c.id) filter (where c.status = 'inativo') as inativas,
           count(c.id) filter (where c.status = 'descartado') as descartadas,
           r.chip_unit_cents,
           coalesce(sum(c.cost_cents) filter (where c.status='ativo'),0) as custo_ativos_cents,
           count(c.id) filter (where c.status='ativo') * r.chip_unit_cents as venda_ativos_cents
    from public.resellers r
    left join public.chips c on c.reseller_id = r.id
    where p_reseller is null or r.id = p_reseller
    group by r.id, r.trade_name, r.legal_name, r.name, r.active, r.chip_unit_cents
  ) x;
  return v;
end $function$;

/* ------------------------------------------------------------------ */
/* Cancelamentos que entram no fechamento do mês                       */
/* ------------------------------------------------------------------ */

create or replace function public.reseller_cancellations(p_reseller uuid, p_competence text)
returns jsonb language plpgsql security definer set search_path = public
as $function$
declare v jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by x.quando), '[]'::jsonb) into v
  from (
    select c.id, c.iccid, c.msisdn, c.vehicle_plate as placa, c.vehicle_model as modelo,
           ca.name as operadora,
           coalesce(c.exit_kind,'cancelamento') as tipo,
           coalesce(c.cancellation_effective_at, c.updated_at) as quando,
           coalesce(c.cancellation_fee_cents,0) as taxa_cents,
           c.status::text as situacao,
           (coalesce(c.cancellation_sent_at, c.cancellation_effective_at, c.updated_at)
              >= (p_competence||'-01')::date
            and coalesce(c.cancellation_sent_at, c.cancellation_effective_at, c.updated_at)
              < ((p_competence||'-01')::date + interval '1 month')) as no_mes
    from public.chips c left join public.carriers ca on ca.id = c.carrier_id
    where c.reseller_id = p_reseller
      and (c.status in ('cancelado','em_cancelamento','reativacao_solicitada','descartado')
           or c.cancellation_sent_at is not null)
  ) x
  where x.no_mes;
  return v;
end $function$;

/* ------------------------------------------------------------------ */
/* Relatório mensal completo                                          */
/* ------------------------------------------------------------------ */

create or replace function public.reseller_monthly_report(p_reseller uuid, p_competence text)
returns jsonb language plpgsql security definer set search_path = public
as $function$
declare
  r public.resellers;
  v_ini date; v_fim date;
  v_os jsonb; v_linhas jsonb; v_cancel jsonb; v_mov jsonb; v_resumo jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if p_competence !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Competencia invalida. Use AAAA-MM.' using errcode='22023';
  end if;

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

  v_cancel := public.reseller_cancellations(p_reseller, p_competence);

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
    'ordem_servico', v_os,
    'resumo_linhas', coalesce(v_resumo, '{}'::jsonb),
    'movimento_veiculos', v_mov,
    'cancelamentos', v_cancel,
    'linhas', v_linhas);
end $function$;

/* ------------------------------------------------------------------ */
/* Envio por e-mail, com o PDF anexado                                */
/* ------------------------------------------------------------------ */

create or replace function public.send_reseller_report_email(
  p_reseller uuid, p_competence text, p_anexos jsonb, p_assunto text default null, p_texto text default null
) returns jsonb language plpgsql security definer set search_path = public, vault, net
as $function$
declare
  r public.resellers;
  v_cfg jsonb; v_senha text; v_segredo text; v_bridge text;
  v_rel jsonb; v_os jsonb; v_req bigint;
  v_total int; v_de text; v_nome text;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select * into r from public.resellers where id = p_reseller;
  if not found then raise exception 'Revendedor nao encontrado.' using errcode='P0002'; end if;
  if coalesce(btrim(r.email),'') = '' then
    raise exception 'Este revendedor nao tem e-mail cadastrado.' using errcode='22023';
  end if;

  select value into v_cfg from public.app_settings where key='smtp';
  select decrypted_secret into v_senha from vault.decrypted_secrets where name='carblock_smtp_pass';
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name='carblock_email_bridge_secret';
  if v_cfg is null or coalesce(v_cfg->>'host','') = '' or v_senha is null or v_segredo is null then
    raise exception 'O envio de e-mail nao esta configurado.' using errcode='22023';
  end if;
  v_bridge := coalesce(v_cfg->>'bridge_url','');
  if v_bridge = '' then raise exception 'A ponte de envio nao esta ligada.' using errcode='22023'; end if;

  v_de := coalesce(nullif(v_cfg->>'from',''), v_cfg->>'user');
  v_nome := coalesce(nullif(v_cfg->>'from_name',''), 'CarBlock Rastreadores');

  v_rel := public.reseller_monthly_report(p_reseller, p_competence);
  v_os := v_rel->'ordem_servico';
  v_total := coalesce((v_os->>'total_cents')::int, 0);

  v_req := net.http_post(
    url := v_bridge,
    headers := jsonb_build_object('Content-Type','application/json',
               'x-carblock-secret', v_segredo),
    body := jsonb_build_object(
      'host', v_cfg->>'host',
      'port', coalesce((v_cfg->>'port')::int, 465),
      'secure', coalesce((v_cfg->>'secure')::boolean, true),
      'user', v_cfg->>'user',
      'pass', v_senha,
      'from', v_nome || ' <' || v_de || '>',
      'to', r.email,
      'subject', coalesce(p_assunto,
         'CarBlock - relatorio de servicos ' || p_competence || ' - ' ||
         coalesce(r.trade_name, r.legal_name, r.name)),
      'text', coalesce(p_texto, 'Segue em anexo o relatorio mensal da CarBlock.'),
      'attachments', coalesce(p_anexos, '[]'::jsonb)),
    timeout_milliseconds := 30000);

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'relatorio_enviado', 'resellers', p_reseller,
          jsonb_build_object('competencia', p_competence, 'para', r.email,
                             'total_cents', v_total, 'request', v_req));

  return jsonb_build_object('ok', true, 'para', r.email, 'request', v_req,
                            'total_cents', v_total);
end $function$;

/* ------------------------------------------------------------------ */
/* Permissões: fecha PUBLIC e anon (o anon herda de PUBLIC)            */
/* ------------------------------------------------------------------ */

revoke all on function public.reseller_lines_summary(uuid) from public, anon;
revoke all on function public.reseller_cancellations(uuid, text) from public, anon;
revoke all on function public.reseller_monthly_report(uuid, text) from public, anon;
revoke all on function public.send_reseller_report_email(uuid, text, jsonb, text, text) from public, anon;

grant execute on function public.reseller_lines_summary(uuid) to authenticated;
grant execute on function public.reseller_cancellations(uuid, text) to authenticated;
grant execute on function public.reseller_monthly_report(uuid, text) to authenticated;
grant execute on function public.send_reseller_report_email(uuid, text, jsonb, text, text) to authenticated;
