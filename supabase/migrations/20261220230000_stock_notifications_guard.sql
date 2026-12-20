-- Correcoes de estoque auditadas em 20/12/2026.
-- Preserva chips, pedidos, logs e histórico comercial.
-- A reversão das funções está na branch de recuperação e no arquivo de snapshot.

CREATE OR REPLACE FUNCTION public.ack_stock_request(p_alert_key text, p_quantity integer DEFAULT NULL::integer, p_note text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_sup uuid; v_car uuid; v_name text; v_carrier_name text;
  v_stock int; v_min int; v_qtd integer; v_id uuid; v_p3 text;
begin
  if not public.is_active_user(v_actor) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  -- A chave gerada por stock_pairs_state() é "estoque:<fornecedor>:<operadora|sem>".
  -- Antes a função exigia "stock:" e recusava TODA chave real: o botão
  -- "Pedido feito" nunca funcionou.
  if p_alert_key is null or p_alert_key not like 'estoque:%' then
    raise exception 'Aviso de estoque inválido: %', coalesce(p_alert_key,'(vazio)');
  end if;

  v_sup := split_part(p_alert_key, ':', 2)::uuid;
  v_p3  := split_part(p_alert_key, ':', 3);
  if v_p3 <> 'sem' and v_p3 <> '' then v_car := v_p3::uuid; end if;

  -- A operacao no banco também bloqueia pedidos de linhas descontinuadas.
  if not exists (
    select 1 from public.stock_pairs_state() p
    where p.alert_key = p_alert_key and not p.nao_pedir and p.alerta_ligado
  ) then
    raise exception 'Pedidos desativados ou alertas desligados para este fornecedor/operadora.' using errcode='22023';
  end if;
  if p_quantity is not null and (p_quantity < 1 or p_quantity > 100000) then
    raise exception 'Quantidade de pedido inválida.' using errcode='22023';
  end if;

  select s.company_name into v_name from public.suppliers s where s.id=v_sup;
  if v_name is null then raise exception 'Fornecedor não encontrado.'; end if;
  if v_car is not null then
    select ca.name into v_carrier_name from public.carriers ca where ca.id=v_car;
  end if;

  v_stock := coalesce((select count(*) from public.chips c
     where c.supplier_id=v_sup and c.carrier_id is not distinct from v_car
       and c.client_id is null and c.reseller_id is null
       and c.status in ('ativo','aguardando_ativacao')),0);
  v_min := public.stock_min_efetivo(v_sup, v_car);
  v_qtd := coalesce(p_quantity, greatest(v_min*2 - v_stock, v_min - v_stock, 1));

  insert into public.stock_requests
    (supplier_id, carrier_id, alert_key, requested_by, quantity_to_buy,
     stock_at_request, min_at_request, note)
  values (v_sup, v_car, p_alert_key, v_actor, v_qtd, v_stock, v_min, p_note)
  returning id into v_id;

  insert into public.alert_acks (alert_key, acknowledged_by, acknowledged_at, signature)
  values (p_alert_key, v_actor, now(),
          jsonb_build_object('stock',v_stock,'min',v_min,'request_id',v_id))
  on conflict (alert_key) do update
    set acknowledged_by=excluded.acknowledged_by, acknowledged_at=excluded.acknowledged_at,
        signature=excluded.signature;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
  values (v_actor, 'pedido_de_chips_registrado', 'supplier', v_sup,
          jsonb_build_object('carrier_id',v_car,'carrier_name',v_carrier_name,
                             'quantidade',v_qtd,'estoque_no_pedido',v_stock,
                             'minimo',v_min,'request_id',v_id,'nota',p_note));

  return jsonb_build_object('ok',true,'request_id',v_id,
    'supplier_name',v_name,'carrier_name',v_carrier_name,
    'quantity',v_qtd,'stock',v_stock,'min',v_min);
end $function$;

CREATE OR REPLACE FUNCTION public.alerts_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_all jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  with candidatos as (
    -- estoque: um alerta por fornecedor x operadora
    select p.alert_key, 'estoque'::text as kind,
      case when p.situacao='zerado' then 'critico' else 'atencao' end as severity,
      case when p.situacao='zerado'
           then 'Estoque ZERADO: ' || p.carrier_name || ' — ' || p.supplier_name
           else 'Estoque baixo: ' || p.carrier_name || ' — ' || p.supplier_name end as title,
      p.estoque as stock, p.minimo as min_stock,
      case when p.situacao='zerado'
           then 'Nenhuma linha disponível. '
           else format('Restam %s de %s linhas. ', p.estoque, p.minimo) end
        || format('Comprar %s. Contato: %s.',
                  greatest(p.minimo*2 - p.estoque, p.falta, 0),
                  coalesce(p.contact_name,'sem contato cadastrado')) as detail,
      '/estoque'::text as href, null::timestamptz as ref_at,
      jsonb_build_object('stock',p.estoque,'min',p.minimo) as signature,
      jsonb_build_object('supplier_id',p.supplier_id,'supplier_name',p.supplier_name,
                         'carrier_id',p.carrier_id,'carrier_name',p.carrier_name,
                         'falta',p.falta,
                         'sugestao',greatest(p.minimo*2 - p.estoque, p.falta, 0),
                         'contato',p.contact_name,'telefone',p.phone,'email',p.email) as ctx
      from public.stock_pairs_state() p
     where p.alerta_ligado and not p.nao_pedir and p.minimo > 0
       and p.estoque <= p.minimo
       and not p.pedido_pendente

    union all

    -- conferência do cancelamento: o próprio sino confirma ou reenvia
    select 'conferencia:' || c.id::text, 'conferencia',
      case when public.business_deadline(c.cancellation_sent_at,72) < now() then 'critico' else 'atencao' end,
      case when public.business_deadline(c.cancellation_sent_at,72) < now()
        then 'Conferência atrasada: ' else 'Conferência a vencer: ' end || coalesce(c.msisdn,c.iccid),
      null::int, null::int,
      'Operadora ' || ca.name || ' · prazo de 72h para confirmar o cancelamento.',
      '/conferencias', public.business_deadline(c.cancellation_sent_at,72),
      jsonb_build_object('deadline', public.business_deadline(c.cancellation_sent_at,72)),
      jsonb_build_object(
        'chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name,
        'revision', c.revision,
        'can_resend', exists (
          select 1 from public.cancellation_attempts a
           where a.chip_id = c.id and a.result = 'pendente' and a.deadline <= now()
        ),
        'attempts', (select count(*) from public.cancellation_attempts a where a.chip_id = c.id)
      )
    from public.chips c join public.carriers ca on ca.id=c.carrier_id
    where c.status='em_cancelamento' and c.cancellation_sent_at is not null

    union all

    select 'ativacao:' || c.id::text, 'ativacao', 'atencao',
      'Ativação vencida: ' || coalesce(c.msisdn,c.iccid), null::int, null::int,
      'Prazo de ativação era ' || to_char(coalesce(c.activation_deadline_override,c.activation_deadline),'DD/MM/YYYY') || '.',
      '/chips', (coalesce(c.activation_deadline_override,c.activation_deadline))::timestamptz,
      jsonb_build_object('deadline', coalesce(c.activation_deadline_override,c.activation_deadline)),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'revision',c.revision)
    from public.chips c
    where c.status='aguardando_ativacao'
      and coalesce(c.activation_deadline_override,c.activation_deadline) < current_date

    union all

    select 'reativacao:' || c.id::text, 'reativacao', 'atencao',
      'Reativação solicitada: ' || coalesce(c.msisdn,c.iccid), null::int, null::int,
      'Aguardando resposta da operadora ' || ca.name || '.',
      '/chips', c.reactivation_requested_at,
      jsonb_build_object('since', c.reactivation_requested_at),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name,'revision',c.revision)
    from public.chips c join public.carriers ca on ca.id=c.carrier_id
    where c.status='reativacao_solicitada'
  ),
  avaliado as (
    select c.*, a.acknowledged_at,
      (select p.full_name from public.profiles p where p.id=a.acknowledged_by) as acknowledged_by_name,
      (a.alert_key is not null and (
         (c.kind='estoque' and
           (a.signature->>'min')::int = c.min_stock
           and c.stock >= (a.signature->>'stock')::int)
         or (c.kind<>'estoque' and a.signature = c.signature))) as acknowledged
    from candidatos c left join public.alert_acks a on a.alert_key=c.alert_key
  ),
  ativos as (select * from avaliado where not coalesce(acknowledged,false))
  select jsonb_build_object(
    'alerts', coalesce((select jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,
        'acknowledged',coalesce(acknowledged,false),'acknowledged_at',acknowledged_at,
        'acknowledged_by_name',acknowledged_by_name,'context',ctx)
      order by case severity when 'critico' then 0 else 1 end, ref_at nulls last, title) from ativos),'[]'::jsonb),
    'acknowledged', coalesce((select jsonb_agg(jsonb_build_object(
        'key',alert_key,'kind',kind,'severity',severity,'title',title,'detail',detail,
        'href',href,'when',ref_at,'stock',stock,'min_stock',min_stock,'acknowledged',true,
        'acknowledged_at',acknowledged_at,'acknowledged_by_name',acknowledged_by_name,
        'context',ctx) order by acknowledged_at desc)
      from avaliado where coalesce(acknowledged,false)),'[]'::jsonb),
    'counts', jsonb_build_object(
      'total',(select count(*) from ativos),
      'critico',(select count(*) from ativos where severity='critico'),
      'estoque',(select count(*) from ativos where kind='estoque'),
      'conferencia',(select count(*) from ativos where kind='conferencia'),
      'ativacao',(select count(*) from ativos where kind='ativacao'),
      'reativacao',(select count(*) from ativos where kind='reativacao'))
  ) into v_all;
  return v_all;
end $function$;

CREATE OR REPLACE FUNCTION public.stock_board()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_out jsonb;
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'alert_key', p.alert_key,
      'supplier_id', p.supplier_id, 'supplier_name', p.supplier_name,
      'contact_name', p.contact_name, 'phone', p.phone, 'email', p.email,
      'carrier_id', p.carrier_id, 'carrier_name', p.carrier_name,
      'disponiveis', p.disponiveis, 'aguardando', p.aguardando,
      'estoque', p.estoque, 'inativas', p.inativas,
      'minimo', p.minimo,
      'minimo_proprio', (select sc.min_stock from public.supplier_carriers sc
                          where sc.supplier_id=p.supplier_id
                            and sc.carrier_id is not distinct from p.carrier_id),
      'minimo_herdado', (select sc.min_stock from public.supplier_carriers sc
                          where sc.supplier_id=p.supplier_id
                            and sc.carrier_id is not distinct from p.carrier_id) is null,
      'alerta_ligado', p.alerta_ligado,
      'nao_pedir', p.nao_pedir,
      'supplier_nao_pedir', (select s.no_new_orders from public.suppliers s where s.id=p.supplier_id),
      'situacao', p.situacao,
      'falta', p.falta,
      -- sem mínimo não há alvo de reposição: 0
      'sugestao_pedido', case when p.minimo <= 0 then 0 else greatest(
        p.minimo + ceil(p.minimo / 2.0)::int - p.estoque,
        p.falta,
        0) end,
      'pedido_pendente', p.pedido_pendente,
      'ultimo_pedido', (select max(r.requested_at) from public.stock_requests r
                         where r.supplier_id=p.supplier_id
                           and r.carrier_id is not distinct from p.carrier_id
                           and r.cancelled_at is null)
    ) order by p.supplier_name, p.carrier_name), '[]'::jsonb)
    into v_out
    from public.stock_pairs_state() p;

  return jsonb_build_object(
    'rows', v_out,
    'resumo', jsonb_build_object(
      'disponiveis', (select coalesce(sum(disponiveis),0) from public.stock_pairs_state()),
      'aguardando',  (select coalesce(sum(aguardando),0)  from public.stock_pairs_state()),
      'estoque',     (select coalesce(sum(estoque),0)     from public.stock_pairs_state()),
      'inativas',    (select coalesce(sum(inativas),0)    from public.stock_pairs_state()),
      'abaixo',      (select count(*) from public.stock_pairs_state() where situacao in ('abaixo','zerado') and alerta_ligado),
      'zerados',     (select count(*) from public.stock_pairs_state() where situacao='zerado' and alerta_ligado),
      'sem_pedido',  (select count(*) from public.stock_pairs_state() where nao_pedir),
      'pares',       (select count(*) from public.stock_pairs_state() where estoque > 0)
    ));
end $function$;

-- pg_cron usa UTC: 09h07, 12h07, 14h07 e 17h07 em São Paulo.
-- A função gerar_avisos_estoque() continua verificando o expediente real.
SELECT cron.schedule('avisos_estoque_2h', '7 12,15,17,20 * * 1-5', 'select public.gerar_avisos_estoque()');
