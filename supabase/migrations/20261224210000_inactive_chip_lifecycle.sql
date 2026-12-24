-- Ciclo de chips inativos: somente descarte é terminal. Nenhum registro é alterado por esta migração.
-- Snapshot original: docs/backup_chip_lifecycle_functions_20261224.sql na branch backup/chips-inativos-ciclo-20261224.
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
 IF p_action='chip_cancelamento_enviado' THEN
   RAISE EXCEPTION 'Use a aba Cancelamentos: informe motivo obrigatório e desvincule antes do envio.' USING ERRCODE='22023';
 END IF;
 IF p_action='chip_ativado' AND r.status='inativo' AND r.cancellation_effective_at IS NOT NULL THEN
    RAISE EXCEPTION 'Linha já cancelada pela operadora: solicite reativação em vez de ativar.' USING ERRCODE='22023';
  END IF;
  IF p_action='chip_inativado' AND r.status IN ('em_cancelamento','reativacao_solicitada') THEN
    RAISE EXCEPTION 'Conclua o pedido de cancelamento ou reativação antes de inativar.' USING ERRCODE='22023';
  END IF;
  IF p_action='chip_reativado' AND p_activation_date < (r.cancellation_effective_at AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A reativação não pode ser anterior ao cancelamento efetivado.' USING ERRCODE='22023'; END IF;
 IF p_action='chip_reativado' AND (r.status<>'reativacao_solicitada' OR p_activation_date IS NULL OR p_activation_date < (r.reactivation_requested_at AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'Confirme a reativação após o pedido.' USING ERRCODE='22023'; END IF; PERFORM set_config('app.chip_action',p_action,true);
 UPDATE public.chips SET
 status=CASE p_action WHEN 'chip_inativado' THEN 'inativo'::public.chip_status WHEN 'chip_ativado' THEN 'ativo'::public.chip_status WHEN 'chip_reativacao_solicitada' THEN 'reativacao_solicitada'::public.chip_status WHEN 'chip_reativado' THEN 'ativo'::public.chip_status WHEN 'chip_cancelamento_enviado' THEN 'em_cancelamento'::public.chip_status WHEN 'chip_cancelado' THEN 'cancelado'::public.chip_status ELSE status END,
 reactivation_requested_at=CASE WHEN p_action='chip_reativacao_solicitada' THEN now() ELSE reactivation_requested_at END, reactivation_date=CASE WHEN p_action='chip_reativado' THEN p_activation_date WHEN p_action='chip_reativacao_solicitada' THEN NULL ELSE reactivation_date END, activation_date=CASE WHEN p_action IN ('chip_ativado','chip_reativado') THEN p_activation_date ELSE activation_date END,
 cancellation_sent_at=CASE WHEN p_action='chip_cancelamento_enviado' THEN now() ELSE cancellation_sent_at END,
 cancellation_effective_at=CASE WHEN p_action='chip_cancelado' THEN now() WHEN p_action='chip_cancelamento_enviado' THEN NULL ELSE cancellation_effective_at END
 WHERE id=p_id;
 -- Notificação exclusiva da equipe: nenhuma mensagem é enviada ao cliente.
 IF p_action IN ('chip_ativado','chip_reativado','chip_reativacao_solicitada','chip_inativado') THEN
  INSERT INTO public.realtime_pings(kind,target_user,title,body,href)
  VALUES ('chip',NULL,'Situação do chip atualizada',
          'ICCID '||r.iccid||' · ação '||p_action,'/chips');
 END IF;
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
  -- A vinculação de um INATIVO nunca deve ativá-lo implicitamente:
  -- ativação exige confirmação explícita do colaborador (e operação externa).
  -- Mantém o comportamento anterior para chips aguardando ativação.
  if new.reseller_id is not null
     and (old.reseller_id is distinct from new.reseller_id)
     and new.status = 'aguardando_ativacao'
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
  -- Fim absoluto do ciclo: nem vínculo, edição ou transferência são permitidos.
  if tg_op='UPDATE' and old.status='descartado' then
    raise exception 'Chip descartado: nenhum dado operacional pode ser modificado.' using errcode='22023';
  end if;
  return new;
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
   -- Edição cadastral não muda o status, salvo a ativação original com data.
   IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status='aguardando_ativacao' AND NEW.status='ativo'
              AND NEW.activation_date IS NOT NULL) THEN
     RAISE EXCEPTION 'Para alterar a situação use uma ação própria do chip.' USING ERRCODE='22023';
   END IF;
   IF NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN RAISE EXCEPTION 'Use a ação específica para alterar a situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_inativado' THEN
   IF OLD.status IN ('inativo','descartado','em_cancelamento','reativacao_solicitada') OR NEW.status<>'inativo' THEN
     RAISE EXCEPTION 'Linha já inativa ou situação de destino inválida.' USING ERRCODE='22023';
   END IF;
   IF NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.activation_date IS DISTINCT FROM OLD.activation_date OR NEW.cancellation_sent_at IS DISTINCT FROM OLD.cancellation_sent_at OR NEW.cancellation_effective_at IS DISTINCT FROM OLD.cancellation_effective_at THEN
     RAISE EXCEPTION 'Inativação não altera vínculo nem datas anteriores.' USING ERRCODE='22023';
   END IF;
  ELSIF a='chip_ativado' THEN
   IF OLD.status NOT IN ('aguardando_ativacao','inativo') OR NEW.status <> 'ativo' OR (OLD.status='inativo' AND OLD.cancellation_effective_at IS NOT NULL) THEN RAISE EXCEPTION 'Ative apenas linha aguardando ou inativa sem cancelamento efetivado. Se foi cancelada, solicite reativação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelamento_enviado' THEN
   -- inativo entrou aqui: é a linha que mais precisa ser cancelada no fornecedor
   IF OLD.status NOT IN ('ativo','aguardando_ativacao','em_cancelamento','inativo') OR NEW.status <> 'em_cancelamento' THEN RAISE EXCEPTION 'Chip não pode ser enviado para cancelamento nesta situação.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> 'cancelado' THEN RAISE EXCEPTION 'Confirme cancelamento somente em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_nao_cancelado' THEN
   IF OLD.status <> 'em_cancelamento' OR NEW.status <> OLD.status THEN RAISE EXCEPTION 'Não cancelado exige chip em cancelamento.' USING ERRCODE='22023'; END IF;
  ELSIF a='chip_conferencia_reativado' THEN IF OLD.status<>'em_cancelamento' OR NEW.status<>'ativo' THEN RAISE EXCEPTION 'Reativação por conferência exige cancelamento pendente.' USING ERRCODE='22023';END IF; ELSIF a='chip_reativacao_solicitada' THEN IF (OLD.status<>'cancelado' AND NOT (OLD.status='inativo' AND OLD.cancellation_effective_at IS NOT NULL)) OR NEW.status<>'reativacao_solicitada' OR NEW.reactivation_requested_at IS NULL THEN RAISE EXCEPTION 'Solicite reativação somente de linha cancelada.' USING ERRCODE='22023'; END IF; ELSIF a='chip_reativado' THEN
   IF OLD.status <> 'reativacao_solicitada' OR NEW.status <> 'ativo' THEN RAISE EXCEPTION 'Confirme somente reativação previamente solicitada.' USING ERRCODE='22023'; END IF;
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
