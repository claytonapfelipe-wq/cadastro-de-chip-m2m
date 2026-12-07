-- Complemento da migração do descarte (20261207001100): as duas funções que
-- precisam reconhecer a situação nova.
--
--   validate_chip  — aceita as ações chip_descartado e chip_cancelado_historico,
--                    senão o UPDATE disparado pelas RPCs cai em
--                    "Operação de chip inválida".
--   list_chips     — devolve as contagens de inativo, reativacao_solicitada e
--                    descartado. Sem isso o total do topo não fechava com a
--                    soma das abas (foi um defeito real encontrado em 07/12).

create or replace function public.validate_chip()
returns trigger language plpgsql security definer set search_path = public as $f$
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
   IF OLD.status NOT IN ('ativo','aguardando_ativacao','em_cancelamento') OR NEW.status <> 'em_cancelamento' THEN RAISE EXCEPTION 'Chip não pode ser enviado para cancelamento nesta situação.' USING ERRCODE='22023'; END IF;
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
END $f$;

create or replace function public.list_chips(p_filter jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $f$
DECLARE today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; result jsonb; pg integer:=greatest(0,least(100000,coalesce((p_filter->>'page')::integer,0))); q text:=left(coalesce(p_filter->>'q',''),100); st text:=coalesce(p_filter->>'status','todos'); grace text:=coalesce(p_filter->>'grace','todos'); sort text:=coalesce(p_filter->>'sort','atualizado');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado.' USING ERRCODE='42501'; END IF;
 WITH filtered AS (
  SELECT c.*,s.company_name AS supplier_name,ca.name AS carrier_name FROM public.chips c JOIN public.suppliers s ON s.id=c.supplier_id JOIN public.carriers ca ON ca.id=c.carrier_id
  WHERE (st='todos' OR c.status::text=st)
  AND (q='' OR CASE WHEN coalesce(p_filter->>'assignment_search','false')='true' AND q ~ '^[0-9]+$' THEN
 (position(q in regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g'))>0
 OR (q ~ '^55[0-9]{10,11}$' AND regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g')=substr(q,3))
 OR (q ~ '^[0-9]{10,11}$' AND regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g')='55'||q)
 OR position(q in c.iccid)>0
 OR (length(q)=15 AND regexp_replace(coalesce(c.imei,''),'[^0-9]','','g')=q))
 ELSE position(lower(q) in lower(coalesce(c.msisdn,'') || ' ' || c.iccid || ' ' || coalesce(c.imei,'')))>0 END)
  AND (nullif(p_filter->>'carrier','') IS NULL OR c.carrier_id::text=p_filter->>'carrier')
  AND (nullif(p_filter->>'supplier','') IS NULL OR c.supplier_id::text=p_filter->>'supplier')
  AND (grace='todos' OR (c.status='aguardando_ativacao' AND CASE grace WHEN 'vencida' THEN c.activation_deadline<today WHEN 'proxima' THEN c.activation_deadline BETWEEN today AND today+7 WHEN 'no_prazo' THEN c.activation_deadline>today+7 ELSE false END))
 ), page_rows AS (
  SELECT * FROM filtered ORDER BY CASE WHEN sort='linha' THEN msisdn END ASC NULLS LAST, CASE WHEN sort='iccid' THEN iccid END ASC, CASE WHEN sort='limite' THEN activation_deadline END ASC, CASE WHEN sort='compra' THEN purchase_date END DESC, CASE WHEN sort='atualizado' THEN updated_at END DESC,id LIMIT 25 OFFSET pg*25
 ) SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM page_rows p),'[]'::jsonb),'total',(SELECT count(*) FROM filtered),'page',pg,'pageSize',25,'today',today,'alertDays',7,'counts',(SELECT jsonb_build_object('total',count(*),'aguardando_ativacao',count(*) FILTER(WHERE status='aguardando_ativacao'),'ativo',count(*) FILTER(WHERE status='ativo'),'em_cancelamento',count(*) FILTER(WHERE status='em_cancelamento'),'cancelado',count(*) FILTER(WHERE status='cancelado'),'reativacao_solicitada',count(*) FILTER(WHERE status='reativacao_solicitada'),'inativo',count(*) FILTER(WHERE status='inativo'),'descartado',count(*) FILTER(WHERE status='descartado')) FROM public.chips)) INTO result;
 RETURN result;
END $f$;
