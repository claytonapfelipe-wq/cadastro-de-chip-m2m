CREATE TABLE public.national_holidays(day date PRIMARY KEY,name text NOT NULL,active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1,updated_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.national_holidays TO authenticated; GRANT ALL ON public.national_holidays TO service_role;
ALTER TABLE public.national_holidays ENABLE ROW LEVEL SECURITY;
CREATE POLICY holidays_read ON public.national_holidays FOR SELECT TO authenticated USING((select public.is_active_user((select auth.uid()))));
CREATE TABLE public.holiday_calendar(id integer PRIMARY KEY,revision integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.holiday_calendar TO authenticated; GRANT ALL ON public.holiday_calendar TO service_role;
ALTER TABLE public.holiday_calendar ENABLE ROW LEVEL SECURITY;
CREATE POLICY calendar_read ON public.holiday_calendar FOR SELECT TO authenticated USING((select public.is_active_user((select auth.uid()))));
INSERT INTO public.holiday_calendar(id) VALUES(1);
CREATE TABLE public.conference_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,chip_id uuid NOT NULL REFERENCES public.chips(id),chip_revision integer NOT NULL,result text NOT NULL,previous_status public.chip_status NOT NULL,new_status public.chip_status NOT NULL,actor_id uuid NOT NULL,actor_name text NOT NULL,notes text,deadline timestamptz NOT NULL,calendar_revision int NOT NULL,before_data jsonb NOT NULL,after_data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(chip_id,chip_revision));
GRANT SELECT ON public.conference_history TO authenticated; GRANT SELECT,INSERT ON public.conference_history TO service_role; GRANT USAGE,SELECT ON SEQUENCE public.conference_history_id_seq TO service_role;
ALTER TABLE public.conference_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY conferences_read ON public.conference_history FOR SELECT TO authenticated USING((select public.is_active_user((select auth.uid()))));
CREATE INDEX conference_history_chip_time ON public.conference_history(chip_id,created_at DESC,id DESC);
CREATE TRIGGER conferences_immutable BEFORE UPDATE OR DELETE ON public.conference_history FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
CREATE TRIGGER holidays_no_delete BEFORE DELETE ON public.national_holidays FOR EACH ROW EXECUTE FUNCTION public.no_physical_delete();
CREATE FUNCTION public.easter_date(y int) RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$ DECLARE a int;y100 int;b int;c int;d int;e int;f int;g int;h int;i int;k int;l int;m int;BEGIN IF y NOT BETWEEN 1900 AND 9998 THEN RAISE EXCEPTION 'Ano deve estar entre 1900 e 9998' USING ERRCODE='22023';END IF;a:=y%19;b:=y/100;c:=y%100;d:=b/4;e:=b%4;f:=(b+8)/25;g:=(b-f+1)/3;h:=(19*a+b-d-g+15)%30;i:=c/4;k:=c%4;l:=(32+2*e+2*i-h-k)%7;m:=(a+11*h+22*l)/451;RETURN make_date(y,(h+l-7*m+114)/31,(h+l-7*m+114)%31+1);END $$;
CREATE FUNCTION public.base_national_holidays(y int) RETURNS TABLE(day date,name text) LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT make_date(y,m,d),n FROM (VALUES(1,1,'Confraternização Universal'),(4,21,'Tiradentes'),(5,1,'Dia do Trabalho'),(9,7,'Independência do Brasil'),(10,12,'Nossa Senhora Aparecida'),(11,2,'Finados'),(11,15,'Proclamação da República'),(11,20,'Consciência Negra'),(12,25,'Natal')) v(m,d,n) WHERE m<>11 OR d<>20 OR y>=2024 UNION ALL SELECT public.easter_date(y)-2,'Sexta-feira da Paixão' $$;
CREATE FUNCTION public.effective_holidays(y int) RETURNS TABLE(day date,name text,active boolean,revision int,custom boolean) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT coalesce(h.day,b.day),coalesce(h.name,b.name),coalesce(h.active,true),coalesce(h.revision,0),h.day IS NOT NULL FROM public.base_national_holidays(y) b FULL JOIN (SELECT * FROM public.national_holidays WHERE extract(year FROM day)=y) h ON h.day=b.day $$;
CREATE FUNCTION public.business_deadline(p_start timestamptz,p_hours int DEFAULT 72) RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE cursor_at timestamptz:=p_start;remaining double precision:=p_hours*3600;local_day date;boundary timestamptz;available double precision;loops int:=0;
BEGIN
 IF p_start IS NULL THEN RETURN NULL;END IF;IF p_hours NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Horas inválidas' USING ERRCODE='22023';END IF;
 WHILE remaining>0 LOOP loops:=loops+1;IF loops>2000 THEN RAISE EXCEPTION 'Calendário sem dias úteis suficientes' USING ERRCODE='22023';END IF;
 local_day:=(cursor_at AT TIME ZONE 'America/Sao_Paulo')::date;boundary:=(local_day+1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
 IF extract(isodow FROM local_day)<6 AND NOT EXISTS(SELECT 1 FROM public.effective_holidays(extract(year FROM local_day)::int) h WHERE h.day=local_day AND h.active) THEN available:=extract(epoch FROM boundary-cursor_at);IF remaining<=available THEN RETURN cursor_at+remaining*interval '1 second';END IF;remaining:=remaining-available;END IF;
 cursor_at:=boundary;
 END LOOP;RETURN cursor_at;
END $$;
CREATE FUNCTION public.save_holiday(p_day date,p_name text,p_active boolean,p_revision int,p_calendar_revision int) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.national_holidays;b jsonb;cal int;
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Somente administrador ativo pode editar feriados.' USING ERRCODE='42501';END IF;
 IF p_day IS NULL OR extract(year FROM p_day) NOT BETWEEN 1900 AND 9998 OR length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR p_name IS NULL OR p_active IS NULL THEN RAISE EXCEPTION 'Feriado inválido.' USING ERRCODE='22023';END IF;
 SELECT revision INTO cal FROM public.holiday_calendar WHERE id=1 FOR UPDATE;IF cal IS DISTINCT FROM p_calendar_revision THEN RAISE EXCEPTION 'Calendário alterado. Revise os feriados antes de salvar.' USING ERRCODE='40001';END IF;
 SELECT * INTO r FROM public.national_holidays WHERE day=p_day FOR UPDATE;
 IF coalesce(r.revision,0) IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Feriado alterado. Atualize.' USING ERRCODE='40001';END IF;b:=CASE WHEN r.day IS NOT NULL THEN to_jsonb(r) ELSE NULL END;
 INSERT INTO public.national_holidays(day,name,active,updated_by) VALUES(p_day,btrim(p_name),p_active,auth.uid()) ON CONFLICT(day) DO UPDATE SET name=excluded.name,active=excluded.active,revision=national_holidays.revision+1,updated_by=auth.uid(),updated_at=now() RETURNING * INTO r;
 UPDATE public.holiday_calendar SET revision=revision+1,updated_at=now() WHERE id=1;
 INSERT INTO public.audit_log(actor_id,action,entity_type,before_data,after_data) VALUES(auth.uid(),'feriado_revisado','feriado',b,to_jsonb(r)||jsonb_build_object('calendar_revision',cal+1,'pending_deadlines_recalculated',true));
END $$;
DO $fix$ DECLARE d text;BEGIN SELECT pg_get_functiondef('public.validate_chip()'::regprocedure) INTO d;d:=replace(d,'ELSIF a=''chip_reativado'' THEN','ELSIF a=''chip_conferencia_reativado'' THEN IF OLD.status<>''em_cancelamento'' OR NEW.status<>''ativo'' THEN RAISE EXCEPTION ''Reativação por conferência exige cancelamento pendente.'' USING ERRCODE=''22023'';END IF; ELSIF a=''chip_reativado'' THEN');EXECUTE d;END $fix$;
CREATE FUNCTION public.conference_check(p_chip uuid,p_revision int,p_result text,p_activation date DEFAULT NULL,p_notes text DEFAULT NULL,p_confirm boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.chips;b jsonb;n jsonb;deadline timestamptz;cal int;action text;actor text;
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';END IF;
 SELECT revision INTO cal FROM public.holiday_calendar WHERE id=1 FOR SHARE;
 SELECT * INTO r FROM public.chips WHERE id=p_chip FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Chip não encontrado' USING ERRCODE='P0002';END IF;
 IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Chip já conferido ou alterado. Atualize.' USING ERRCODE='40001';END IF;
 IF r.status<>'em_cancelamento' OR r.cancellation_sent_at IS NULL OR p_result IS NULL OR p_result NOT IN('cancelado','nao_cancelado','reativar') OR NOT coalesce(p_confirm,false) OR length(p_notes)>2000 THEN RAISE EXCEPTION 'Confirme resultado válido para chip em cancelamento.' USING ERRCODE='22023';END IF;
 deadline:=public.business_deadline(r.cancellation_sent_at,72);b:=to_jsonb(r);action:=CASE p_result WHEN 'cancelado' THEN 'chip_cancelado' WHEN 'reativar' THEN 'chip_conferencia_reativado' ELSE 'chip_nao_cancelado' END;
 PERFORM set_config('app.chip_action',action,true);
 UPDATE public.chips SET status=CASE p_result WHEN 'cancelado' THEN 'cancelado'::public.chip_status WHEN 'reativar' THEN 'ativo'::public.chip_status ELSE status END,activation_date=CASE WHEN p_result='reativar' THEN p_activation ELSE activation_date END,cancellation_effective_at=CASE WHEN p_result='cancelado' THEN now() ELSE cancellation_effective_at END WHERE id=p_chip RETURNING to_jsonb(chips.*) INTO n;
 SELECT full_name||' (@'||username||')' INTO actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.conference_history(chip_id,chip_revision,result,previous_status,new_status,actor_id,actor_name,notes,deadline,calendar_revision,before_data,after_data) VALUES(p_chip,p_revision,p_result,r.status,(n->>'status')::public.chip_status,auth.uid(),actor,nullif(btrim(p_notes),''),deadline,cal,b,n);
END $$;
CREATE FUNCTION public.list_conferences(p_filter jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE result jsonb;q text:=lower(left(coalesce(p_filter->>'q',''),100));pg int:=greatest(0,least(100000,coalesce((p_filter->>'page')::int,0)));st text:=coalesce(p_filter->>'status','todos');
BEGIN
 IF NOT public.is_active_user(auth.uid()) THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';END IF;
 WITH pending AS(SELECT c.*,ca.name AS carrier_name,s.company_name AS supplier_name,public.business_deadline(c.cancellation_sent_at,72) AS deadline FROM public.chips c JOIN public.carriers ca ON ca.id=c.carrier_id JOIN public.suppliers s ON s.id=c.supplier_id WHERE c.status='em_cancelamento'),f AS(SELECT * FROM pending WHERE (q='' OR position(q in lower(coalesce(msisdn,'')||' '||iccid||' '||coalesce(imei,'')))>0) AND (st='todos' OR (deadline<now())=(st='atrasados')) AND (nullif(p_filter->>'carrier','') IS NULL OR carrier_id::text=p_filter->>'carrier') AND (nullif(p_filter->>'supplier','') IS NULL OR supplier_id::text=p_filter->>'supplier')),p AS(SELECT * FROM f ORDER BY CASE WHEN p_filter->>'sort'='envio_desc' THEN cancellation_sent_at END DESC,CASE WHEN p_filter->>'sort'='linha' THEN msisdn END ASC,deadline,id LIMIT 25 OFFSET pg*25)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM p),'[]'::jsonb),'total',(SELECT count(*) FROM f),'pending',(SELECT count(*) FROM pending),'overdue',(SELECT count(*) FROM pending WHERE deadline<now()),'calendarRevision',(SELECT revision FROM public.holiday_calendar WHERE id=1),'serverNow',now(),'pageSize',25) INTO result;RETURN result;
END $$;
REVOKE EXECUTE ON FUNCTION public.easter_date(int),public.base_national_holidays(int),public.effective_holidays(int),public.business_deadline(timestamptz,int),public.save_holiday(date,text,boolean,int,int),public.conference_check(uuid,int,text,date,text,boolean),public.list_conferences(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.easter_date(int),public.base_national_holidays(int),public.effective_holidays(int),public.business_deadline(timestamptz,int),public.save_holiday(date,text,boolean,int,int),public.conference_check(uuid,int,text,date,text,boolean),public.list_conferences(jsonb) TO authenticated,service_role;