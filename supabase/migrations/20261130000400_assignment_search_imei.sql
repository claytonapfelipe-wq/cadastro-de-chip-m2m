-- Normalização somente na busca de vínculo; não altera identificadores armazenados.
DO $migration$ DECLARE d text; old_clause text; new_clause text; BEGIN
 SELECT pg_get_functiondef('public.list_chips(jsonb)'::regprocedure) INTO d;
 old_clause:=$old$(q='' OR position(lower(q) in lower(coalesce(c.msisdn,'') || ' ' || c.iccid || ' ' || coalesce(c.imei,'')))>0)$old$;
 new_clause:=$new$(q='' OR CASE WHEN coalesce(p_filter->>'assignment_search','false')='true' AND q ~ '^[0-9]+$' THEN
 (position(q in regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g'))>0
 OR (q ~ '^55[0-9]{10,11}$' AND regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g')=substr(q,3))
 OR (q ~ '^[0-9]{10,11}$' AND regexp_replace(coalesce(c.msisdn,''),'[^0-9]','','g')='55'||q)
 OR position(q in c.iccid)>0
 OR (length(q)=15 AND regexp_replace(coalesce(c.imei,''),'[^0-9]','','g')=q))
 ELSE position(lower(q) in lower(coalesce(c.msisdn,'') || ' ' || c.iccid || ' ' || coalesce(c.imei,'')))>0 END)$new$;
 IF position(old_clause in d)=0 THEN RAISE EXCEPTION 'Definição de list_chips inesperada; revisar antes de aplicar.'; END IF;
 EXECUTE replace(d,old_clause,new_clause);
END $migration$;
