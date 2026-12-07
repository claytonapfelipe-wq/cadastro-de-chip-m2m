-- Homologação: limite manual sem remover o cálculo padrão.
ALTER TABLE public.chips ADD COLUMN activation_deadline_override date;
ALTER TABLE public.chips ALTER COLUMN activation_deadline DROP EXPRESSION;
-- A coluna existente preserva os valores e índices. O trigger mantém o cálculo.
DO $migration$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;
 d:=replace(d,$old$IF NEW.client_id IS NULL AND (NEW.vehicle_model IS NOT NULL OR NEW.vehicle_plate IS NOT NULL) THEN RAISE EXCEPTION 'Veículo exige cliente vinculado.' USING ERRCODE='22023'; END IF;$old$,'');
 d:=replace(d,'NEW.activation_date < NEW.purchase_date OR NEW.activation_date > today','NEW.activation_date > today');
 d:=replace(d,'OR NEW.activation_date IS NOT NULL OR NEW.cancellation_sent_at','OR NEW.cancellation_sent_at');
 d:=replace(d,'NEW.status <> ''aguardando_ativacao'' OR ','');
 d:=replace(d,'IF NEW.status IS DISTINCT FROM OLD.status OR NEW.activation_date IS DISTINCT FROM OLD.activation_date OR NEW.cancellation_sent_at','IF NEW.cancellation_sent_at');
 d:=replace(d,'NEW.updated_by:=u; NEW.updated_at:=now(); RETURN NEW;','NEW.activation_deadline:=coalesce(NEW.activation_deadline_override,NEW.purchase_date+90); IF length(NEW.vehicle_model)>120 OR (NEW.vehicle_plate IS NOT NULL AND NEW.vehicle_plate !~ ''^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'') THEN RAISE EXCEPTION ''Veículo ou placa inválidos.'' USING ERRCODE=''22023''; END IF; NEW.updated_by:=u; NEW.updated_at:=now(); RETURN NEW;');
 IF position('NEW.activation_deadline:=coalesce' in d)=0 THEN RAISE EXCEPTION 'Validador incompatível'; END IF;
 EXECUTE d;
 SELECT pg_get_functiondef('public.save_chip(jsonb,uuid[])'::regprocedure) INTO d;
 d:=replace(d,'''purchase_date'',''notes''','''purchase_date'',''notes'',''activation_date'',''activation_deadline_override'',''vehicle_model'',''vehicle_plate''');
 d:=replace(d,'purchase_date,notes,created_by,updated_by)','purchase_date,notes,created_by,updated_by,activation_deadline_override,activation_date,status,vehicle_model,vehicle_plate)');
 d:=replace(d,'p_data->>''notes'',u,u) RETURNING','p_data->>''notes'',u,u,(p_data->>''activation_deadline_override'')::date,(p_data->>''activation_date'')::date,CASE WHEN p_data->>''activation_date'' IS NOT NULL THEN ''ativo''::public.chip_status ELSE ''aguardando_ativacao''::public.chip_status END,nullif(btrim(p_data->>''vehicle_model''),''''),nullif(p_data->>''vehicle_plate'','''')) RETURNING');
 d:=replace(d,'notes=p_data->>''notes'' WHERE id=cid','notes=p_data->>''notes'',activation_deadline_override=CASE WHEN p_data ? ''activation_deadline_override'' THEN (p_data->>''activation_deadline_override'')::date ELSE activation_deadline_override END,activation_date=CASE WHEN p_data ? ''activation_date'' THEN (p_data->>''activation_date'')::date ELSE activation_date END,status=CASE WHEN status=''aguardando_ativacao'' AND p_data->>''activation_date'' IS NOT NULL THEN ''ativo''::public.chip_status ELSE status END,vehicle_model=CASE WHEN p_data ? ''vehicle_model'' THEN nullif(btrim(p_data->>''vehicle_model''),'''') ELSE vehicle_model END,vehicle_plate=CASE WHEN p_data ? ''vehicle_plate'' THEN nullif(p_data->>''vehicle_plate'','''') ELSE vehicle_plate END WHERE id=cid');
 IF position('activation_deadline_override=CASE' in d)=0 THEN RAISE EXCEPTION 'save_chip incompatível'; END IF;
 EXECUTE d;
END $migration$;
