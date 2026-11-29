-- Requires a temporary etapa3sql_ collaborator. All business data rolls back.
DO $$ DECLARE u uuid; c uuid; s uuid; ch uuid; a uuid; b uuid; f jsonb; ok boolean; n int;
BEGIN
SELECT id INTO u FROM public.profiles WHERE username LIKE 'etapa3sql_%' AND active LIMIT 1; IF u IS NULL THEN RAISE EXCEPTION 'FALHA fixture'; END IF;
PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);PERFORM set_config('role','authenticated',true);
IF NOT public.valid_document('529.982.247-25') OR NOT public.valid_document('04.252.011/0001-10') OR public.valid_document('11111111111') OR public.valid_document('52998224724') THEN RAISE EXCEPTION 'FALHA documentos'; END IF;
f:=jsonb_build_object('name','Cliente transacional','document','529.982.247-25','email','a@b.com','phone','11999999999');a:=public.save_customer(f);
b:=public.save_customer(f||jsonb_build_object('document','04.252.011/0001-10','name','Segundo cliente'));
ok:=false;BEGIN PERFORM public.save_customer(f||jsonb_build_object('document','52998224725'));EXCEPTION WHEN unique_violation THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA unicidade';END IF;
ok:=false;BEGIN PERFORM public.save_customer(f||jsonb_build_object('document','52998224724'));EXCEPTION WHEN invalid_parameter_value THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA CPF inválido';END IF;
SELECT id INTO c FROM public.carriers WHERE name='Vivo';s:=public.save_supplier(NULL,'Fornecedor teste clientes',NULL,NULL,NULL,NULL,ARRAY[c]);ch:=public.save_chip(jsonb_build_object('iccid','000444444444444','msisdn','000444','supplier_id',s,'carrier_id',c,'purchase_date',(now() AT TIME ZONE 'America/Sao_Paulo')::date));
ok:=false;BEGIN PERFORM public.assign_chip(ch,1,NULL,a,'Carro','ABC1D23',false);EXCEPTION WHEN invalid_parameter_value THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA confirmação';END IF;
PERFORM public.assign_chip(ch,1,NULL,a,'Carro','ABC1D23',true);
IF (SELECT client_id FROM public.chips WHERE id=ch) IS DISTINCT FROM a OR (SELECT vehicle_plate FROM public.chips WHERE id=ch)<>'ABC1D23' THEN RAISE EXCEPTION 'FALHA vínculo';END IF;
ok:=false;BEGIN PERFORM public.assign_chip(ch,1,NULL,b,NULL,NULL,true);EXCEPTION WHEN serialization_failure THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA concorrência revisão';END IF;
PERFORM public.assign_chip(ch,2,a,b,'Novo carro','DEF1234',true);
IF (SELECT client_id FROM public.chips WHERE id=ch) IS DISTINCT FROM b THEN RAISE EXCEPTION 'FALHA transferência';END IF;
SELECT count(*) INTO n FROM public.customer_history WHERE chip_id=ch AND action='chip_transferido';IF n<>2 THEN RAISE EXCEPTION 'FALHA histórico ambos';END IF;
PERFORM public.customer_active(b,1,false);IF (SELECT client_id FROM public.chips WHERE id=ch) IS DISTINCT FROM b THEN RAISE EXCEPTION 'FALHA inativação perde vínculos';END IF;
ok:=false;BEGIN PERFORM public.assign_chip(ch,3,b,b,NULL,NULL,true);EXCEPTION WHEN invalid_parameter_value THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA vínculo inativo';END IF;
PERFORM public.assign_chip(ch,3,b,NULL,NULL,NULL,true);IF (SELECT client_id FROM public.chips WHERE id=ch) IS NOT NULL OR (SELECT vehicle_plate FROM public.chips WHERE id=ch) IS NOT NULL THEN RAISE EXCEPTION 'FALHA desvínculo';END IF;
ok:=false;BEGIN UPDATE public.customers SET active=true WHERE id=b;EXCEPTION WHEN insufficient_privilege THEN ok:=true;END;IF NOT ok THEN RAISE EXCEPTION 'FALHA escrita direta';END IF;
IF (SELECT count(*) FROM public.audit_log WHERE entity_type='cliente' AND entity_id=a)<>0 THEN RAISE EXCEPTION 'FALHA auditoria global colaborador';END IF;
RAISE EXCEPTION 'ETAPA4_OK (rollback: documentos, CRUD, vínculo, transferência, históricos, revisão, inativação e RLS)';END $$;