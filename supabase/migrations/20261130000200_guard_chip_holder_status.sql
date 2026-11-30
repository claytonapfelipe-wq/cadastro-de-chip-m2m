-- Preserva a titularidade durante cancelamento e reativação pendente.
-- O gatilho protege inclusive chamadas ao RPC legado e futuras rotas.
CREATE FUNCTION public.guard_chip_holder_status() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
  IF OLD.status::text NOT IN ('ativo','aguardando_ativacao') OR NEW.status::text NOT IN ('ativo','aguardando_ativacao') THEN
   RAISE EXCEPTION 'Titularidade bloqueada: aguarde a confirmação da reativação. O vínculo anterior será preservado.' USING ERRCODE='22023';
  END IF;
  IF OLD.client_id IS NOT NULL AND coalesce(current_setting('app.holder_reason',true),'') NOT IN ('venda do veículo','troca de titularidade','erro de cadastro','outro') THEN
   RAISE EXCEPTION 'Informe o motivo obrigatório da alteração de titularidade.' USING ERRCODE='22023';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER chips_guard_holder_status BEFORE UPDATE OF client_id ON public.chips FOR EACH ROW EXECUTE FUNCTION public.guard_chip_holder_status();
REVOKE EXECUTE ON FUNCTION public.guard_chip_holder_status() FROM PUBLIC,anon,authenticated;
-- Proíbe também criação futura de vínculo direto em situação bloqueada.
CREATE FUNCTION public.guard_new_chip_holder_status() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.client_id IS NOT NULL AND NEW.status::text NOT IN ('ativo','aguardando_ativacao') THEN
  RAISE EXCEPTION 'Titularidade bloqueada até confirmação da reativação.' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER chips_guard_new_holder_status BEFORE INSERT ON public.chips FOR EACH ROW EXECUTE FUNCTION public.guard_new_chip_holder_status();
REVOKE EXECUTE ON FUNCTION public.guard_new_chip_holder_status() FROM PUBLIC,anon,authenticated;
