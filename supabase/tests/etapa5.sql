-- All rows and calendar revisions roll back; existing admin account is not changed.
DO $$ DECLARE u uuid; admin_id uuid; c uuid; s uuid; ch uuid; cal int; sent timestamptz; deadline timestamptz; ok boolean; r jsonb;
BEGIN
SELECT id INTO u FROM public.profiles WHERE username LIKE 'etapa3sql_%' AND active LIMIT 1;
SELECT p.id INTO admin_id FROM public.profiles p JOIN public.user_roles ur ON ur.user_id=p.id WHERE p.active AND ur.role='administrador' LIMIT 1;
IF u IS NULL OR admin_id IS NULL THEN RAISE EXCEPTION 'FALHA fixture';END IF;
PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);PERFORM set_config('role','authenticated',true);
IF public.business_deadline('2026-11-27T15:00:00Z',72)<>'2026-12-02T15:00:00Z'::timestamptz OR public.business_deadline('2026-12-31T15:00:00Z',72)<>'2027-01-06T15:00:00Z'::timestamptz OR public.business_deadline('2026-11-28T15:00:00Z',72)<>'2026-12-03T03:00:00Z'::timestamptz THEN RAISE EXCEPTION 'FALHA 72 horas úteis';END IF;
IF public.business_seconds('2026-11-27T15:00:00Z','2026-12-02T15:00:00Z')<>72*3600 THEN RAISE EXCEPTION 'FALHA segundos úteis';END IF;
IF NOT EXISTS(SELECT 1 FROM public.effective_holidays(2030) WHERE day='2030-04-19' AND active) OR EXISTS(SELECT 1 FROM public.effective_holidays(2026) WHERE day='2026-02-17') THEN RAISE EXCEPTION 'FALHA feriados futuros/facultativos';END IF;
SELECT revision INTO cal FROM public.holiday_calendar WHERE id=1;
ok:=false;BEGIN PERFORM public.save_holiday('2026-11-30','Feriado teste',true,0,cal);EXCEPTION WHEN insufficient_privilege THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA colaborador altera feriado';END IF;
SELECT id INTO c FROM public.carriers WHERE name='Vivo';s:=public.save_supplier(NULL,'Fornecedor teste conferências',NULL,NULL,NULL,NULL,ARRAY[c]);ch:=public.save_chip(jsonb_build_object('iccid','000555555555555','supplier_id',s,'carrier_id',c,'purchase_date',(now() AT TIME ZONE 'America/Sao_Paulo')::date));
PERFORM public.chip_action(ch,1,'chip_cancelamento_enviado');SELECT cancellation_sent_at INTO sent FROM public.chips WHERE id=ch;deadline:=public.business_deadline(sent,72);
r:=public.list_conferences(jsonb_build_object('q','000555555555555'));IF (r->>'total')::int<>1 THEN RAISE EXCEPTION 'FALHA automático';END IF;
PERFORM public.conference_check(ch,2,'nao_cancelado',NULL,'Ainda pendente',true);
IF (SELECT cancellation_sent_at FROM public.chips WHERE id=ch) IS DISTINCT FROM sent OR public.business_deadline(sent,72) IS DISTINCT FROM deadline OR (SELECT status FROM public.chips WHERE id=ch)<>'em_cancelamento' THEN RAISE EXCEPTION 'FALHA não cancelado reinicia prazo';END IF;
ok:=false;BEGIN PERFORM public.conference_check(ch,2,'cancelado',NULL,NULL,true);EXCEPTION WHEN serialization_failure THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA confirmação concorrente';END IF;
PERFORM public.conference_check(ch,3,'reativar',(now() AT TIME ZONE 'America/Sao_Paulo')::date,NULL,true);
IF (SELECT status FROM public.chips WHERE id=ch)<>'ativo' OR (SELECT count(*) FROM public.conference_history WHERE chip_id=ch)<>2 OR (public.list_conferences(jsonb_build_object('q','000555555555555'))->>'total')::int<>0 THEN RAISE EXCEPTION 'FALHA reativação/conferências';END IF;
PERFORM public.chip_action(ch,4,'chip_cancelamento_enviado');PERFORM public.conference_check(ch,5,'cancelado',NULL,NULL,true);
IF (SELECT status FROM public.chips WHERE id=ch)<>'cancelado' OR (SELECT cancellation_effective_at FROM public.chips WHERE id=ch) IS NULL THEN RAISE EXCEPTION 'FALHA cancelado';END IF;
PERFORM set_config('request.jwt.claims',json_build_object('sub',admin_id,'role','authenticated')::text,true);
PERFORM public.save_holiday('2026-11-30','Feriado teste',true,0,cal);
IF public.business_deadline('2026-11-27T15:00:00Z',72)<>'2026-12-03T15:00:00Z'::timestamptz THEN RAISE EXCEPTION 'FALHA revisão recalcula';END IF;
ok:=false;BEGIN PERFORM public.save_holiday('2026-11-30','Outra revisão',false,1,cal);EXCEPTION WHEN serialization_failure THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA revisão concorrente calendário';END IF;
IF EXISTS(SELECT 1 FROM public.conference_history WHERE chip_id=ch AND calendar_revision<>cal) THEN RAISE EXCEPTION 'FALHA histórico calendário alterado';END IF;
RAISE EXCEPTION 'ETAPA5_OK (rollback: 72h úteis, fim de semana, virada de ano, feriados, revisão admin, resultados, prazo preservado, concorrência e histórico)';END $$;