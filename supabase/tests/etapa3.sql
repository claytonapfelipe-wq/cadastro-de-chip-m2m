-- Real database tests. Requires one temporary active collaborator whose username
-- starts with etapa3sql_. Always raises ETAPA3_OK at the end, rolling back every
-- chip, supplier, history and global-audit row. Do not run as a normal migration.
DO $$
DECLARE u uuid; s uuid; c uuid; other uuid; a uuid; b uuid; f jsonb; r public.chips; h record; n bigint; ok boolean; old_time timestamptz; result jsonb;
BEGIN
 SELECT p.id INTO u FROM public.profiles p JOIN public.user_roles ur ON ur.user_id=p.id WHERE p.username LIKE 'etapa3sql_%' AND p.active AND ur.role='colaborador' LIMIT 1;
 IF u IS NULL THEN RAISE EXCEPTION 'FALHA: colaborador temporario ausente'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 SELECT id INTO c FROM public.carriers WHERE name='Vivo'; SELECT id INTO other FROM public.carriers WHERE name='Tim';
 s:=public.save_supplier(NULL,'Fornecedor transacional etapa 3',NULL,NULL,NULL,NULL,ARRAY[c]);
 f:=jsonb_build_object('msisdn','000123','iccid','  '' 0012345678901234567890 ','imei','000987','supplier_id',s,'carrier_id',c,'purchase_date',((now() AT TIME ZONE 'America/Sao_Paulo')::date-83)::text);
 a:=public.save_chip(f);
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('iccid',12345)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA iccid numerico'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('msisdn',12345)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA linha numerica'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('imei',12345)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA imei numerico'; END IF;
 SELECT * INTO r FROM public.chips WHERE id=a;
 IF r.iccid<>'0012345678901234567890' OR r.msisdn<>'000123' OR r.imei<>'000987' OR r.status<>'aguardando_ativacao' OR r.activation_deadline<>r.purchase_date+90 OR r.client_id IS NOT NULL THEN RAISE EXCEPTION 'FALHA texto/status/90 dias/cliente'; END IF;
 SELECT * INTO h FROM public.chip_history WHERE chip_id=a;
 IF h.actor_id<>u OR h.before_data IS NOT NULL OR h.new_status<>'aguardando_ativacao' OR h.actor_name IS NULL THEN RAISE EXCEPTION 'FALHA historico criacao'; END IF;
 IF (SELECT count(*) FROM public.audit_log WHERE entity_id=a)<>0 THEN RAISE EXCEPTION 'FALHA colaborador le auditoria global'; END IF;
 ok:=false; BEGIN INSERT INTO public.chips(iccid) VALUES('2'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA insert direto'; END IF;
 ok:=false; BEGIN UPDATE public.chips SET status='ativo' WHERE id=a; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA update direto'; END IF;
 ok:=false; BEGIN DELETE FROM public.chips WHERE id=a; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA delete direto'; END IF;
 ok:=false; BEGIN UPDATE public.chip_history SET actor_name='fraude' WHERE chip_id=a; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA historico alteravel'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('status','ativo')); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA status generico'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('iccid','002','client_id',gen_random_uuid())); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA cliente'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('carrier_id',other),ARRAY[a]); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA combinacao invalida'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f); EXCEPTION WHEN raise_exception THEN ok:=SQLERRM LIKE 'Esta linha%'; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA confirmacao linha'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f,ARRAY[a]); EXCEPTION WHEN unique_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA unicidade iccid'; END IF;
 b:=public.save_chip(f || jsonb_build_object('iccid','000222'),ARRAY[a]);
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('iccid','000333'),ARRAY[a]); EXCEPTION WHEN raise_exception THEN ok:=SQLERRM LIKE 'Esta linha%'; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA confirmacao desatualizada'; END IF;
 -- Data errors must leave chip and history unchanged.
 ok:=false; BEGIN PERFORM public.chip_action(a,1,'chip_ativado',r.purchase_date-1); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA ativacao anterior compra'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('id',a,'revision',1,'purchase_date',((now() AT TIME ZONE 'America/Sao_Paulo')::date+1)::text),ARRAY[b]); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA compra futura'; END IF;
 IF (SELECT revision FROM public.chips WHERE id=a)<>1 OR (SELECT count(*) FROM public.chip_history WHERE chip_id=a)<>1 THEN RAISE EXCEPTION 'FALHA atomicidade erro'; END IF;
 ok:=false; BEGIN PERFORM public.chip_action(a,1,'chip_cancelado'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA cancelar aguardando'; END IF;
 result:=public.list_chips(jsonb_build_object('grace','proxima','q','0012345678901234567890'));
 IF (result->>'total')::int<>1 OR (result->>'alertDays')::int<>7 THEN RAISE EXCEPTION 'FALHA carencia 7 dias'; END IF;
 PERFORM public.chip_action(a,1,'chip_ativado',r.purchase_date);
 IF (SELECT status FROM public.chips WHERE id=a)<>'ativo' THEN RAISE EXCEPTION 'FALHA ativar'; END IF;
 ok:=false; BEGIN PERFORM public.chip_action(a,1,'chip_cancelamento_enviado'); EXCEPTION WHEN serialization_failure THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA revisao concorrente'; END IF;
 PERFORM public.chip_action(a,2,'chip_cancelamento_enviado');
 SELECT cancellation_sent_at INTO old_time FROM public.chips WHERE id=a;
 IF old_time IS NULL THEN RAISE EXCEPTION 'FALHA timestamp envio'; END IF;
 PERFORM public.chip_action(a,3,'chip_nao_cancelado');
 IF (SELECT status FROM public.chips WHERE id=a)<>'em_cancelamento' THEN RAISE EXCEPTION 'FALHA nao cancelado muda status'; END IF;
 PERFORM public.chip_action(a,4,'chip_cancelado');
 IF (SELECT cancellation_effective_at FROM public.chips WHERE id=a)<old_time THEN RAISE EXCEPTION 'FALHA timestamp efetivacao'; END IF;
 ok:=false; BEGIN PERFORM public.save_chip(f || jsonb_build_object('msisdn','outro')); EXCEPTION WHEN unique_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA iccid cancelado unico'; END IF;
 ok:=false; BEGIN PERFORM public.chip_action(a,5,'chip_reativado',((now() AT TIME ZONE 'America/Sao_Paulo')::date-1)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA reativacao anterior cancelamento'; END IF;
 PERFORM public.chip_action(a,5,'chip_reativado',(now() AT TIME ZONE 'America/Sao_Paulo')::date);
 SELECT * INTO r FROM public.chips WHERE id=a;
 IF r.status<>'ativo' OR r.cancellation_sent_at IS DISTINCT FROM old_time OR r.cancellation_effective_at IS NULL OR r.revision<>6 THEN RAISE EXCEPTION 'FALHA reativacao preserva historico'; END IF;
 PERFORM public.save_chip(f || jsonb_build_object('id',a,'revision',6,'notes','edicao'),ARRAY[b]);
 SELECT * INTO r FROM public.chips WHERE id=a;
 IF r.status<>'ativo' OR r.revision<>7 OR r.notes<>'edicao' THEN RAISE EXCEPTION 'FALHA edicao sem transicao'; END IF;
 SELECT count(*) INTO n FROM public.chip_history WHERE chip_id=a; IF n<>7 THEN RAISE EXCEPTION 'FALHA historico completo %',n; END IF;
 SELECT * INTO h FROM public.chip_history WHERE chip_id=a AND action='chip_nao_cancelado';
 IF h.previous_status<>'em_cancelamento' OR h.new_status<>'em_cancelamento' THEN RAISE EXCEPTION 'FALHA historico nao cancelado'; END IF;
 -- Pagination/counts and exact grace boundaries (all data is rolled back).
 FOR n IN 1..28 LOOP PERFORM public.save_chip(f || jsonb_build_object('msisdn','','iccid','800'||lpad(n::text,4,'0'),'purchase_date',((now() AT TIME ZONE 'America/Sao_Paulo')::date-91)::text)); END LOOP;
 result:=public.list_chips(jsonb_build_object('q','800','grace','vencida','page',1));
 IF (result->>'total')::int<>28 OR jsonb_array_length(result->'rows')<>3 THEN RAISE EXCEPTION 'FALHA paginacao/contagem'; END IF;
 EXECUTE 'RESET ROLE';
 SELECT count(*) INTO n FROM public.audit_log WHERE entity_id=a AND entity_type='chip' AND actor_id=u AND target_user_id IS NULL;
 IF n<>7 THEN RAISE EXCEPTION 'FALHA auditoria global %',n; END IF;
 ok:=false; BEGIN DELETE FROM public.chips WHERE id=a; EXCEPTION WHEN raise_exception THEN ok:=SQLERRM LIKE 'Exclusao fisica%'; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA delete privilegiado'; END IF;
 ok:=false; BEGIN DELETE FROM public.chip_history WHERE chip_id=a; EXCEPTION WHEN raise_exception THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'FALHA imutabilidade'; END IF;
 RAISE EXCEPTION 'ETAPA3_OK (transacao revertida: CRUD, vinculos, texto, unicidade, transicoes, revisao, 90/7 dias, RLS, auditoria, historico e paginacao)';
END $$;