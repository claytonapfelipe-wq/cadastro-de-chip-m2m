DO $fix$ DECLARE d text;BEGIN
SELECT pg_get_functiondef('public.chip_action(uuid,int,text,date)'::regprocedure) INTO d;
d:=replace(d,'SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;', 'IF p_action IN (''chip_cancelado'',''chip_nao_cancelado'') THEN PERFORM public.conference_check(p_id,p_revision,CASE WHEN p_action=''chip_cancelado'' THEN ''cancelado'' ELSE ''nao_cancelado'' END,NULL,NULL,true);RETURN p_id;END IF; SELECT * INTO r FROM public.chips WHERE id=p_id FOR UPDATE;');EXECUTE d;
SELECT pg_get_functiondef('public.effective_holidays(int)'::regprocedure) INTO d;d:=replace(d,'FROM public.base_national_holidays(y) b FULL JOIN','FROM (SELECT day,string_agg(name,'' / '' ORDER BY name) AS name FROM public.base_national_holidays(y) GROUP BY day) b FULL JOIN');EXECUTE d;
END $fix$;