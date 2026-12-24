-- BACKUP das 7 funções, ANTES de mudanças do ciclo de chips inativos. Reversão exige avaliação dos dados posteriores.
-- assign_chip
CREATE OR REPLACE FUNCTION public.assign_chip(p_chip uuid, p_revision integer, p_expected_customer uuid, p_customer uuid, p_model text DEFAULT NULL::text, p_plate text DEFAULT NULL::text, p_confirm boolean DEFAULT false, p_imei text DEFAULT NULL::text, p_sale_cents integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.chips;
  b jsonb;
  n jsonb;
  action text;
  plate text := nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),'');
  model text := nullif(btrim(p_model),'');
  imei_novo text := nullif(regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g'), '');
  venda int := nullif(p_sale_cents, 0);
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select * into r from public.chips where id = p_chip for update;
  if not found then
    raise exception 'Chip não encontrado' using errcode='P0002';
  end if;

  if r.revision is distinct from p_revision
     or r.client_id is distinct from p_expected_customer then
    raise exception 'Vínculo alterado por outro usuário; atualize.' using errcode='40001';
  end if;

  if not coalesce(p_confirm, false) then
    raise exception 'Confirme explicitamente o vínculo ou transferência.' using errcode='22023';
  end if;

  perform 1 from public.customers where id in (r.client_id, p_customer) order by id for update;

  if p_customer is not null and r.reseller_id is not null then
    raise exception 'Chip esta com o revendedor %. Desvincule antes de passar ao cliente.',
      coalesce((select coalesce(trade_name, legal_name, name) from public.resellers where id = r.reseller_id), 'desconhecido')
      using errcode='22023';
  end if;

  if p_customer is not null
     and not exists (select 1 from public.customers where id = p_customer and active) then
    raise exception 'Selecione cliente ativo.' using errcode='22023';
  end if;

  if length(model) > 120
     or (plate is not null and plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') then
    raise exception 'Modelo muito longo ou placa inválida.' using errcode='22023';
  end if;

  -- ---------------------------------------------------------------------
  -- A ÚNICA trava do sistema, a pedido do dono:
  -- indo para um cliente, a linha precisa ter valor de venda.
  -- Já tendo valor, não precisa informar de novo.
  -- ---------------------------------------------------------------------
  if p_customer is not null
     and coalesce(r.sale_cents, 0) = 0
     and coalesce(venda, 0) = 0 then
    raise exception 'Informe o valor mensal da venda desta linha para vinculá-la. Sem ele o lucro não fecha no painel.'
      using errcode='22023';
  end if;

  if imei_novo is not null and length(imei_novo) <> 15 then
    raise warning 'IMEI com % dígitos (o normal é 15). Gravando assim mesmo.', length(imei_novo);
  end if;

  action := case
    when p_customer is null then 'chip_desvinculado'
    when r.client_id is null then 'chip_vinculado'
    when r.client_id = p_customer then 'veiculo_editado'
    else 'chip_transferido' end;

  b := to_jsonb(r);
  perform set_config('app.chip_action', action, true);

  update public.chips
     set client_id = p_customer,
         vehicle_model = model,
         vehicle_plate = plate,
         imei = coalesce(imei_novo, imei),
         sale_cents = coalesce(venda, sale_cents)
   where id = p_chip
  returning to_jsonb(chips.*) into n;

  if r.client_id is not null then
    perform public.customer_event(r.client_id, p_chip, action, b, n);
  end if;
  if p_customer is not null and p_customer is distinct from r.client_id then
    perform public.customer_event(p_customer, p_chip, action, b, n);
  end if;
end $function$;

-- chip_action
CREATE OR REPLACE FUNCTION public.chip_action(p_id uuid, p_revision integer, p_action text, p_activation_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u uuid:=auth.uid(); r public.chips;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 IF p_action IN ('chip_cancelado','chip_nao_cancelado') THEN PERFORM public.conference_check(p_id,p_revision,CASE WHEN p_action='chip_cancelado' THEN 'cancelado' ELSE 'nao_cancelado' END,NULL,NULL,true);RETURN p_id;END IF; SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('chip_ativado','chip_cancelamento_enviado','chip_cancelado','chip_nao_cancelado','chip_reativacao_solicitada','chip_reativado','chip_inativado') THEN RAISE EXCEPTION 'Ação inválida.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_reativado' AND p_activation_date < (r.cancellation_effective_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A reativação não pode ser anterior ao cancelamento efetivado.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_reativado' AND (r.status<>'reativacao_solicitada' OR p_activation_date IS NULL OR p_activation_date < (r.reactivation_requested_at AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'Confirme a reativação após o pedido.' USING ERRCODE='22023'; END IF; PERFORM set_config('app.chip_action',p_action,true);
 UPDATE public.chips SET
 status=CASE p_action WHEN 'chip_inativado' THEN 'inativo'::public.chip_status WHEN 'chip_ativado' THEN 'ativo'::public.chip_status WHEN 'chip_reativacao_solicitada' THEN 'reativacao_solicitada'::public.chip_status WHEN 'chip_reativado' THEN 'ativo'::public.chip_status WHEN 'chip_cancelamento_enviado' THEN 'em_cancelamento'::public.chip_status WHEN 'chip_cancelado' THEN 'cancelado'::public.chip_status ELSE status END,
 reactivation_requested_at=CASE WHEN p_action='chip_reativacao_solicitada' THEN now() ELSE reactivation_requested_at END, reactivation_date=CASE WHEN p_action='chip_reativado' THEN p_activation_date WHEN p_action='chip_reativacao_solicitada' THEN NULL ELSE reactivation_date END, activation_date=CASE WHEN p_action IN ('chip_ativado','chip_reativado') THEN p_activation_date ELSE activation_date END,
 cancellation_sent_at=CASE WHEN p_action='chip_cancelamento_enviado' THEN now() ELSE cancellation_sent_at END,
 cancellation_effective_at=CASE WHEN p_action='chip_cancelado' THEN now() WHEN p_action='chip_cancelamento_enviado' THEN NULL ELSE cancellation_effective_at END
 WHERE id=p_id;
 RETURN p_id;
end $function$;

-- chips_ativar_no_vinculo_revendedor
CREATE OR REPLACE FUNCTION public.chips_ativar_no_vinculo_revendedor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date;
begin
  -- só quando a linha passa a pertencer ao revendedor, e só nas situações
  -- que significam "ainda não ativada"
  if new.reseller_id is not null
     and (old.reseller_id is distinct from new.reseller_id)
     and new.status in ('aguardando_ativacao', 'inativo')
  then
    v_data := coalesce(new.purchase_date, v_hoje);
    if v_data > v_hoje then
      v_data := v_hoje;
    end if;

    new.status := 'ativo';
    new.activation_date := coalesce(new.activation_date, v_data);
  end if;

  return new;
end $function$;

-- guard_chip_disposal
CREATE OR REPLACE FUNCTION public.guard_chip_disposal()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a text := coalesce(current_setting('app.chip_action', true), '');
begin
  if new.status = 'descartado' and (tg_op = 'INSERT' or old.status is distinct from 'descartado') then
    if a <> 'chip_descartado' then
      raise exception 'Descarte so pela acao propria de descarte.' using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(new.disposal_reason, '')), '') is null then
      raise exception 'Informe o motivo do descarte.' using errcode = '22023';
    end if;
    new.disposed_at := coalesce(new.disposed_at, now());
    new.disposed_by := coalesce(new.disposed_by, auth.uid());
  end if;
  -- Descarte e definitivo: nada sai de descartado, nem por edicao direta.
  if tg_op = 'UPDATE' and old.status = 'descartado' and new.status <> 'descartado' then
    raise exception 'Chip descartado nao pode voltar: o descarte e definitivo.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.status = 'descartado'
     and (new.disposal_reason is distinct from old.disposal_reason
          or new.disposed_at is distinct from old.disposed_at) then
    raise exception 'O registro do descarte e imutavel.' using errcode = '22023';
  end if;
  return new;
end $function$;

-- save_chip
CREATE OR REPLACE FUNCTION public.save_chip(p_data jsonb, p_duplicate_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  u uuid := auth.uid();
  cid uuid := nullif(p_data->>'id','')::uuid;
  old public.chips;
  line text := nullif(public.normalize_iccid(p_data->>'msisdn'),'');
  duplicates uuid[]; confirmation uuid[];
BEGIN
  IF u IS NULL OR NOT public.is_active_user(u) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_data->'iccid') IS DISTINCT FROM 'string'
     OR (p_data ? 'msisdn' AND jsonb_typeof(p_data->'msisdn') NOT IN ('string','null'))
     OR (p_data ? 'imei' AND jsonb_typeof(p_data->'imei') NOT IN ('string','null')) THEN
    RAISE EXCEPTION 'ICCID, linha e IMEI devem ser enviados como texto, nunca número.' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE k NOT IN
      ('id','revision','msisdn','iccid','imei','carrier_id','supplier_id','purchase_date',
       'notes','activation_date','activation_deadline_override','vehicle_model','vehicle_plate',
       'cost_cents','sale_cents')) THEN
    RAISE EXCEPTION 'Campos não permitidos. Use as ações de situação.' USING ERRCODE='22023';
  END IF;

  IF cid IS NOT NULL THEN
    SELECT * INTO old FROM public.chips WHERE id=cid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado.' USING ERRCODE='P0002'; END IF;
    IF (p_data->>'revision')::integer IS DISTINCT FROM old.revision THEN
      RAISE EXCEPTION 'Registro alterado por outro usuário. Atualize e tente novamente.' USING ERRCODE='40001';
    END IF;
  END IF;

  IF line IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('chip_line:' || line,0));
    SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) INTO duplicates
      FROM public.chips WHERE msisdn=line AND (cid IS NULL OR id<>cid);
    SELECT coalesce(array_agg(DISTINCT x ORDER BY x),'{}'::uuid[]) INTO confirmation
      FROM unnest(coalesce(p_duplicate_ids,'{}'::uuid[])) x;
    IF cardinality(duplicates)>0 AND duplicates IS DISTINCT FROM confirmation THEN
      RAISE EXCEPTION 'Esta linha já existe. Confirme explicitamente para continuar.'
        USING ERRCODE='P0001', DETAIL=array_to_json(duplicates)::text;
    END IF;
  END IF;

  PERFORM set_config('app.chip_action', CASE WHEN cid IS NULL THEN 'chip_criado' ELSE 'chip_editado' END, true);

  IF cid IS NULL THEN
    INSERT INTO public.chips(msisdn,iccid,imei,carrier_id,supplier_id,purchase_date,notes,
      created_by,updated_by,activation_deadline_override,activation_date,status,
      vehicle_model,vehicle_plate,cost_cents,sale_cents)
    VALUES(line,p_data->>'iccid',p_data->>'imei',(p_data->>'carrier_id')::uuid,
      (p_data->>'supplier_id')::uuid,(p_data->>'purchase_date')::date,p_data->>'notes',
      u,u,(p_data->>'activation_deadline_override')::date,(p_data->>'activation_date')::date,
      CASE WHEN p_data->>'activation_date' IS NOT NULL THEN 'ativo'::public.chip_status
           ELSE 'aguardando_ativacao'::public.chip_status END,
      nullif(btrim(p_data->>'vehicle_model'),''),nullif(p_data->>'vehicle_plate',''),
      (p_data->>'cost_cents')::int,(p_data->>'sale_cents')::int)
    RETURNING id INTO cid;
  ELSE
    UPDATE public.chips SET
      msisdn=line, iccid=p_data->>'iccid', imei=p_data->>'imei',
      carrier_id=(p_data->>'carrier_id')::uuid, supplier_id=(p_data->>'supplier_id')::uuid,
      purchase_date=(p_data->>'purchase_date')::date, notes=p_data->>'notes',
      activation_deadline_override=CASE WHEN p_data ? 'activation_deadline_override'
        THEN (p_data->>'activation_deadline_override')::date ELSE activation_deadline_override END,
      activation_date=CASE WHEN p_data ? 'activation_date'
        THEN (p_data->>'activation_date')::date ELSE activation_date END,
      status=CASE WHEN status='aguardando_ativacao' AND p_data->>'activation_date' IS NOT NULL
        THEN 'ativo'::public.chip_status ELSE status END,
      vehicle_model=CASE WHEN p_data ? 'vehicle_model'
        THEN nullif(btrim(p_data->>'vehicle_model'),'') ELSE vehicle_model END,
      vehicle_plate=CASE WHEN p_data ? 'vehicle_plate'
        THEN nullif(p_data->>'vehicle_plate','') ELSE vehicle_plate END,
      cost_cents=CASE WHEN p_data ? 'cost_cents' THEN (p_data->>'cost_cents')::int ELSE cost_cents END,
      sale_cents=CASE WHEN p_data ? 'sale_cents' THEN (p_data->>'sale_cents')::int ELSE sale_cents END
    WHERE id=cid;
  END IF;
  RETURN cid;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'ICCID já cadastrado, inclusive em chips cancelados.' USING ERRCODE='23505';
end $function$;

-- set_reseller_chips
CREATE OR REPLACE FUNCTION public.set_reseller_chips(p_reseller uuid, p_chips uuid[], p_vinculo boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_count integer := 0;
  v_chip public.chips;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor nao encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF coalesce(array_length(p_chips, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um chip.' USING ERRCODE = '22023';
  END IF;
  IF array_length(p_chips, 1) > 500 THEN
    RAISE EXCEPTION 'Envie no maximo 500 chips por vez.' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_vinculo, false) THEN
    PERFORM set_config('app.chip_action', 'chip_vinculado', true);
    FOR v_chip IN
      SELECT * FROM public.chips WHERE id = ANY(p_chips) ORDER BY id FOR UPDATE
    LOOP
      IF v_chip.reseller_id = p_reseller THEN
        CONTINUE;
      END IF;
      IF v_chip.reseller_id IS NOT NULL THEN
        RAISE EXCEPTION 'Chip % ja esta com outro revendedor. Desvincule antes.', v_chip.iccid
          USING ERRCODE = '22023';
      END IF;
      IF v_chip.client_id IS NOT NULL THEN
        RAISE EXCEPTION 'Chip % esta vinculado a um cliente (%). Desvincule antes de passar ao revendedor.',
          v_chip.iccid, coalesce(public.chip_holder_label(v_chip.client_id, NULL), 'cliente')
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.chips
         SET reseller_id = p_reseller, updated_by = v_user, updated_at = now()
       WHERE id = v_chip.id;
      v_count := v_count + 1;
    END LOOP;
    PERFORM set_config('app.chip_action', '', true);
  ELSE
    PERFORM set_config('app.chip_action', 'chip_desvinculado', true);
    UPDATE public.chips
       SET reseller_id = NULL, updated_by = v_user, updated_at = now()
     WHERE id = ANY(p_chips) AND reseller_id = p_reseller;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    PERFORM set_config('app.chip_action', '', true);
  END IF;

  RETURN v_count;
end $function$;

-- validate_chip
CREATE OR REPLACE FUNCTION public.validate_chip()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u uuid := auth.uid(); a text := current_setting('app.chip_action',true); today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF u IS NULL OR NOT public.is_active_user(u) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 NEW.iccid := public.normalize_iccid(NEW.iccid);
 NEW.msisdn := nullif(public.normalize_iccid(NEW.msisdn),'');
 NEW.imei := nullif(btrim(coalesce(NEW.imei,'')),''); NEW.notes := nullif(btrim(coalesce(NEW.notes,'')),'');
 IF NEW.iccid !~ '^[0-9]{1,32}$' THEN RAISE EXCEPTION 'ICCID obrigatório: use até 32 dígitos como texto.' USING ERRCODE='22023'; END IF;
 IF length(NEW.msisdn)>32 OR length(NEW.imei)>32 OR length(NEW.notes)>2000 THEN RAISE EXCEPTION 'Linha/IMEI: máximo 32 caracteres; observações: máximo 2000.' USING ERRCODE='22023'; END IF;

 IF NEW.purchase_date > today THEN RAISE EXCEPTION 'A data de compra não pode estar no futuro.' USING ERRCODE='22023'; END IF;
 IF NEW.activation_date > today THEN RAISE EXCEPTION 'A data de ativação não pode estar no futuro.' USING ERRCODE='22023'; END IF;
 IF NEW.purchase_date IS NOT NULL AND NEW.activation_date IS NOT NULL AND NEW.activation_date < NEW.purchase_date THEN RAISE EXCEPTION 'A ativação não pode ser anterior à compra.' USING ERRCODE='22023'; END IF;
 IF NEW.last_connection_at > now() THEN RAISE EXCEPTION 'Última conexão não pode estar no futuro.' USING ERRCODE='22023';END IF;
 IF NEW.cancellation_sent_at > now() OR NEW.cancellation_effective_at > now() OR (NEW.cancellation_effective_at IS NOT NULL AND (NEW.cancellation_sent_at IS NULL OR NEW.cancellation_effective_at < NEW.cancellation_sent_at)) THEN RAISE EXCEPTION 'Datas de cancelamento incoerentes.' USING ERRCODE='22023'; END IF;
 IF TG_OP='INSERT' OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id OR NEW.carrier_id IS DISTINCT FROM OLD.carrier_id THEN
  IF NOT EXISTS (SELECT 1 FROM public.supplier_carriers sc JOIN public.suppliers s ON s.id=sc.supplier_id JOIN public.carriers c ON c.id=sc.carrier_id WHERE sc.supplier_id=NEW.supplier_id AND sc.carrier_id=NEW.carrier_id AND s.active AND c.active) THEN RAISE EXCEPTION 'Selecione fornecedor e operadora ativos com vínculo válido.' USING ERRCODE='22023'; END IF;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.record_source='importacao' AND a='chip_importado' THEN
   IF NEW.client_id IS NOT NULL THEN RAISE EXCEPTION 'Vínculo deve usar RPC de titularidade' USING ERRCODE='22023'; END IF;
  ELSE
   IF NEW.record_source='importacao' THEN RAISE EXCEPTION 'Ação de importação inválida' USING ERRCODE='22023'; END IF;
   IF a IS DISTINCT FROM 'chip_criado' OR NEW.cancellation_sent_at IS NOT NULL OR NEW.cancellation_effective_at IS NOT NULL THEN RAISE EXCEPTION 'Cadastro inicia aguardando ativação.' USING ERRCODE='22023'; END IF;
  END IF;
  NEW.created_by:=u; NEW.created_at:=now(); NEW.revision:=1;
 ELSE
  IF a IN ('chip_vinculado','chip_desvinculado','chip_transferido','veiculo_editado') THEN IF NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'Vínculo não altera situação.' USING ERRCODE='22023'; END IF; ELSIF a='chip_editado' THEN
   IF NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN RAISE EXCEPTION 'Use a ação específica para alterar a situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_inativado' THEN
   IF OLD.status='inativo' OR NEW.status<>'inativo' THEN
     RAISE EXCEPTION 'Linha já inativa ou situação de destino inválida.' USING ERRCODE='22023';
   END IF;
   IF NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.activation_date IS DISTINCT FROM OLD.activation_date OR NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN
     RAISE EXCEPTION 'Inativação não altera vínculo nem datas anteriores.' USING ERRCODE='22023';
   END IF;
  ELSIF a='chip_ativado' THEN
   IF OLD.status NOT IN ('aguardando_ativacao','inativo') OR NEW.status <> 'ativo' THEN RAISE EXCEPTION 'Somente chip aguardando pode ser ativado.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelamento_enviado' THEN
   -- inativo entrou aqui: é a linha que mais precisa ser cancelada no fornecedor
   IF OLD.status NOT IN ('ativo','aguardando_ativacao','em_cancelamento','inativo') OR NEW.status <> 'em_cancelamento' THEN RAISE EXCEPTION 'Chip não pode ser enviado para cancelamento nesta situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> 'cancelado' THEN RAISE EXCEPTION 'Confirme cancelamento somente em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_nao_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> OLD.status THEN RAISE EXCEPTION 'Não cancelado exige chip em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_conferencia_reativado' THEN IF OLD.status<>'em_cancelamento' OR NEW.status<>'ativo' THEN RAISE EXCEPTION 'Reativação por conferência exige cancelamento pendente.' USING ERRCODE='22023';END IF; ELSIF a='chip_reativacao_solicitada' THEN IF OLD.status<>'cancelado' OR NEW.status<>'reativacao_solicitada' OR NEW.reactivation_requested_at IS NULL THEN RAISE EXCEPTION 'Solicite reativação somente de linha cancelada.' USING ERRCODE='22023'; END IF; ELSIF a='chip_reativado' THEN
   IF OLD.status <> 'reativacao_solicitada' OR NEW.status <> 'ativo' THEN RAISE EXCEPTION 'Reative somente um chip cancelado.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelado_historico' THEN
   IF OLD.status <> 'inativo' OR NEW.status <> 'cancelado' THEN RAISE EXCEPTION 'Só chip inativo volta para cancelado.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_descartado' THEN
   IF NEW.status <> 'descartado' THEN RAISE EXCEPTION 'Ação de descarte exige a situação descartado.' USING ERRCODE='22023'; END IF;
  ELSE RAISE EXCEPTION 'Operação de chip inválida.' USING ERRCODE='22023'; END IF;
  NEW.created_by:=OLD.created_by; NEW.created_at:=OLD.created_at; NEW.revision:=OLD.revision+1;
 END IF;
 NEW.activation_deadline:=coalesce(NEW.activation_deadline_override, CASE WHEN NEW.purchase_date IS NOT NULL THEN NEW.purchase_date+90 ELSE NULL END);
 IF length(NEW.vehicle_model)>120 OR (NEW.vehicle_plate IS NOT NULL AND NEW.vehicle_plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') THEN RAISE EXCEPTION 'Veículo ou placa inválidos.' USING ERRCODE='22023'; END IF; NEW.updated_by:=u; NEW.updated_at:=now(); RETURN NEW;
end $function$;
