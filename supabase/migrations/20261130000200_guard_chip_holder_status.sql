-- Vínculo interno de conferência: independente da situação operacional da linha.
-- Preserva autenticação, revisão concorrente e histórico da operação original.
DO $migration$
DECLARE d text; old_clause text;
BEGIN
 SELECT pg_get_functiondef('public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean)'::regprocedure) INTO d;
 old_clause := $old$IF p_customer IS NOT NULL AND r.status='cancelado' THEN RAISE EXCEPTION 'Reative o chip cancelado antes de vinculá-lo.' USING ERRCODE='22023'; END IF;$old$;
 IF position(old_clause in d)=0 THEN RAISE EXCEPTION 'Definição de assign_chip inesperada'; END IF;
 d:=replace(d,old_clause,'');
 -- A troca ou remoção do cliente não apaga os dados do veículo.
 old_clause := 'vehicle_model=CASE WHEN p_customer IS NOT NULL THEN model END,vehicle_plate=CASE WHEN p_customer IS NOT NULL THEN plate END';
 IF position(old_clause in d)=0 THEN RAISE EXCEPTION 'Campos do veículo inesperados'; END IF;
 d:=replace(d,old_clause,'vehicle_model=CASE WHEN p_customer IS DISTINCT FROM r.client_id THEN r.vehicle_model ELSE model END,vehicle_plate=CASE WHEN p_customer IS DISTINCT FROM r.client_id THEN r.vehicle_plate ELSE plate END');
 EXECUTE d;
END $migration$;
