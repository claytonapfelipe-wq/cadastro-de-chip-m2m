-- Reuse results only within each call. The effective calendar is refreshed at year boundaries.
set local lock_timeout='3s';
CREATE OR REPLACE FUNCTION public.business_deadline(p_start timestamp with time zone, p_hours integer DEFAULT 72)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE holiday_year integer; holidays date[]; cursor_at timestamptz:=p_start;remaining double precision:=p_hours*3600;local_day date;boundary timestamptz;available double precision;loops int:=0;
BEGIN
 IF p_start IS NULL THEN RETURN NULL;END IF;IF p_hours NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Horas inválidas' USING ERRCODE='22023';END IF;
 WHILE remaining>0 LOOP loops:=loops+1;IF loops>2000 THEN RAISE EXCEPTION 'Calendário sem dias úteis suficientes' USING ERRCODE='22023';END IF;
 local_day:=(cursor_at AT TIME ZONE 'America/Sao_Paulo')::date;boundary:=(local_day+1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
 IF holiday_year IS DISTINCT FROM extract(year FROM local_day)::int THEN
   holiday_year:=extract(year FROM local_day)::int;
   holidays:=array(select h.day from public.effective_holidays(holiday_year) h where h.active);
 END IF;
 IF extract(isodow FROM local_day)<6 AND NOT (local_day=any(holidays)) THEN available:=extract(epoch FROM boundary-cursor_at);IF remaining<=available THEN RETURN cursor_at+remaining*interval '1 second';END IF;remaining:=remaining-available;END IF;
 cursor_at:=boundary;
 END LOOP;RETURN cursor_at;
END $function$;
CREATE OR REPLACE FUNCTION public.reactivation_deadline(p_start timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE STRICT
 SET search_path TO ''
AS $function$
declare
  holiday_year integer; holidays date[];
  local_start timestamp := p_start at time zone 'America/Sao_Paulo';
  d date := local_start::date;
  inicio timestamp;
  fim timestamp;
  saldo interval := interval '72 hours';
begin
  for i in 1..366 loop
    if holiday_year is distinct from extract(year from d)::int then
      holiday_year:=extract(year from d)::int;
      holidays:=array(select h.day from public.effective_holidays(holiday_year) h where h.active);
    end if;
    if extract(isodow from d) <= 5 and not (d=any(holidays)) then
      inicio := greatest(local_start,d+time '08:00');
      fim := d+time '18:00';
      if inicio < fim then
        if fim-inicio >= saldo then return (inicio+saldo) at time zone 'America/Sao_Paulo'; end if;
        saldo := saldo-(fim-inicio);
      end if;
    end if;
    d := d+1;
  end loop;
  raise exception 'Verifique o calendário de feriados.';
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

  with pairs as materialized (select * from public.stock_pairs_state()),
  detail as (select coalesce(jsonb_agg(jsonb_build_object(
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
    as items from pairs p)

  select jsonb_build_object(
    'rows', items,
    'resumo', jsonb_build_object(
      'disponiveis', (select coalesce(sum(disponiveis),0) from pairs),
      'aguardando',  (select coalesce(sum(aguardando),0)  from pairs),
      'estoque',     (select coalesce(sum(estoque),0)     from pairs),
      'inativas',    (select coalesce(sum(inativas),0)    from pairs),
      'abaixo',      (select count(*) from pairs where situacao in ('abaixo','zerado') and alerta_ligado),
      'zerados',     (select count(*) from pairs where situacao='zerado' and alerta_ligado),
      'sem_pedido',  (select count(*) from pairs where nao_pedir),
      'pares',       (select count(*) from pairs where estoque > 0)
    )) into v_out from detail;
  return v_out;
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

  with cancellations as materialized (
    select id,carrier_id,msisdn,iccid,revision, public.business_deadline(cancellation_sent_at,72) computed_deadline
    from public.chips where status='em_cancelamento' and cancellation_sent_at is not null
  ), reactivations as materialized (
    select id,carrier_id,msisdn,iccid,revision,status,reactivation_requested_at,
      public.reactivation_deadline(reactivation_requested_at) computed_deadline
    from public.chips where status='reativacao_solicitada'
  ), candidatos as (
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
      case when c.computed_deadline < now() then 'critico' else 'atencao' end,
      case when c.computed_deadline < now()
        then 'Conferência atrasada: ' else 'Conferência a vencer: ' end || coalesce(c.msisdn,c.iccid),
      null::int, null::int,
      'Operadora ' || ca.name || ' · prazo de 72 horas úteis para confirmar o cancelamento.',
      '/conferencias', c.computed_deadline,
      jsonb_build_object('deadline', c.computed_deadline),
      jsonb_build_object(
        'chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'carrier_name',ca.name,
        'revision', c.revision,
        'can_resend', exists (
          select 1 from public.cancellation_attempts a
           where a.chip_id = c.id and a.result = 'pendente' and a.deadline <= now()
        ),
        'attempts', (select count(*) from public.cancellation_attempts a where a.chip_id = c.id)
      )
    from cancellations c join public.carriers ca on ca.id=c.carrier_id
    where c.computed_deadline<=now()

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

    select 'reativacao:'||c.id,'reativacao',
      case when c.computed_deadline<=now() then 'critico' else 'atencao' end,
      'A linha já reativou? '||coalesce(c.msisdn,c.iccid),null::int,null::int,
      ca.name||case when c.computed_deadline<=now() then ' · Prazo vencido em ' else ' · Prazo até ' end||
      to_char(c.computed_deadline at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')||' (São Paulo). Confira diariamente.',
      '/reativacao',c.computed_deadline,jsonb_build_object('since',c.reactivation_requested_at),
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'revision',c.revision)
    from reactivations c join public.carriers ca on ca.id=c.carrier_id
    where c.status='reativacao_solicitada'
    union all
    select 'avisar:'||t.id||':'||c.revision,'reativacao','atencao',
      'Linha ativa · '||coalesce(c.msisdn,c.iccid),null::int,null::int,
      case when cu.id is not null then 'Cliente vinculado · '||cu.name
           when re.id is not null then 'Revendedor vinculado · '||re.name
           else 'Sem vínculo ativo. Vincule a linha ao solicitante.' end,
      '/chips',t.confirmed_at,'{}'::jsonb,
      jsonb_build_object('chip_id',c.id,'iccid',c.iccid,'msisdn',c.msisdn,'ativa',true,
        'vinculada',cu.id is not null or re.id is not null)
    from public.reactivation_tracking t join public.chips c on c.id=t.chip_id
    left join public.customers cu on cu.id=c.client_id and cu.active
    left join public.resellers re on re.id=c.reseller_id and re.active
    where c.status='ativo' and c.reactivation_requested_at=t.requested_at
      and t.confirmed_at is not null and t.informed_at is null
  ),
  avaliado as (
    select c.*, a.acknowledged_at,
      (select p.full_name from public.profiles p where p.id=a.acknowledged_by) as acknowledged_by_name,
      (a.alert_key is not null and (
         (c.kind='estoque' and
           (a.signature->>'min')::int = c.min_stock
           and c.stock >= (a.signature->>'stock')::int)
         or (c.kind not in ('estoque','conferencia','reativacao') and a.signature = c.signature))) as acknowledged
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
CREATE OR REPLACE FUNCTION public.audit_directory()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not coalesce(public.is_active_user(auth.uid()),false) then raise insufficient_privilege;end if;
 return (
 with names as (
 select id,full_name||' (@'||username||')' label,active,0 priority,created_at stamp from public.profiles
 union all select actor_id,actor_label,null,1,max(created_at) from public.audit_log where actor_id is not null group by actor_id,actor_label
 union all select actor_id,actor_name,null,2,max(created_at) from public.customer_history where actor_id is not null and actor_name is not null group by actor_id,actor_name
 union all select actor_id,actor_name,null,2,max(created_at) from public.chip_history where actor_id is not null and actor_name is not null group by actor_id,actor_name
 union all select target_user_id,coalesce(after_data->>'full_name',before_data->>'full_name',after_data->>'username',before_data->>'username'),null,3,created_at
 from public.audit_log where target_user_id is not null and action like 'usuario_%'
 ), chosen as (
 select distinct on(id) id,coalesce(nullif(trim(label),''),'ID '||id::text) as name,active
 from names order by id,(nullif(trim(label),'') is null),priority,stamp desc,label
 )
 select coalesce(jsonb_agg(c order by active desc nulls last,name,id),'[]') from chosen c);
end $function$;
