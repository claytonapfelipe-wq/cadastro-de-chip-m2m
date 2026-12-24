-- Descarte só de chip desvinculado; impede titular preso em registro terminal.
CREATE OR REPLACE FUNCTION public.discard_chip(p_id uuid, p_revision integer, p_reason text, p_note text DEFAULT NULL::text, p_cpf text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u uuid := auth.uid(); r public.chips; meu text; digitado text; motivo text;
begin
  if u is null or not public.is_active_user(u) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  -- Motivo proprio: a tela manda o texto e o banco cria/reaproveita.
  motivo := nullif(btrim(coalesce(p_reason,'')), '');
  if motivo is not null and not exists (select 1 from public.disposal_reasons where code = motivo and active) then
    motivo := public.add_disposal_reason(motivo);
  end if;
  if motivo is null then
    raise exception 'Informe o motivo do descarte.' using errcode = '22023';
  end if;

  -- Conferencia do CPF: e a trava contra descarte por acidente.
  select cpf into meu from public.profiles where id = u;
  if meu is null then
    raise exception 'Cadastre seu CPF antes de concluir um descarte.' using errcode = '22023';
  end if;
  digitado := regexp_replace(coalesce(p_cpf,''), '[^0-9]', '', 'g');
  if digitado = '' then
    raise exception 'Digite seu CPF para concluir o descarte.' using errcode = '22023';
  end if;
  if digitado <> meu then
    raise exception 'O CPF digitado nao confere com o CPF do seu cadastro.' using errcode = '22023';
  end if;

  select * into r from public.chips where id = p_id for update;
  if not found then raise exception 'Chip nao encontrado.' using errcode = 'P0002'; end if;
  if r.revision is distinct from p_revision then
    raise exception 'Registro alterado por outro usuario. Atualize e tente novamente.' using errcode = '40001';
  end if;
  if r.status = 'descartado' then
    raise exception 'Chip ja descartado.' using errcode = '22023';
  end if;

  -- Não deixar vínculo preso para sempre em chip descartado.
  if r.client_id is not null or r.reseller_id is not null then
    raise exception 'Desvincule o chip do cliente ou revendedor antes do descarte definitivo.'
      using errcode='22023';
  end if;

  perform set_config('app.chip_action', 'chip_descartado', true);
  update public.chips set
    status = 'descartado',
    disposal_reason = motivo,
    disposed_at = now(),
    disposed_by = u,
    notes = case when nullif(btrim(coalesce(p_note, '')), '') is null then notes
                 else left(concat_ws(' | ', notes, 'Descarte: ' || btrim(p_note)), 2000) end
  where id = p_id;
  return p_id;
end $function$;

-- Data de ativação do inativo só pela ação própria.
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
   IF OLD.status='inativo' AND NEW.activation_date IS DISTINCT FROM OLD.activation_date THEN
     RAISE EXCEPTION 'Use Ativar linha para registrar a data de ativação de chip inativo.' USING ERRCODE='22023';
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
