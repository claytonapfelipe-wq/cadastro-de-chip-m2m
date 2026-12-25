-- ROLLBACK CONDICIONAL DO IMEI (NÃO EXECUTAR AUTOMATICAMENTE).
-- Execução exige avaliação do administrador e backup da situação atual.
-- Se uma única linha tiver sido alterada depois, toda a transação é desfeita.
DO $body$
DECLARE v_actor uuid;v_restore integer;v_expected integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('carblock:imei-correction:20261225',0));
 LOCK TABLE public.chips IN SHARE ROW EXCLUSIVE MODE;
 SELECT user_id INTO v_actor FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id
  WHERE r.role='administrador' AND p.active ORDER BY user_id LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Administrador não encontrado.'; END IF;
 IF to_regclass('carblock_maintenance.imei_cleanup_20261225') IS NULL THEN
  RAISE EXCEPTION 'Arquivo de recuperação IMEI não existe.';
 END IF;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 PERFORM set_config('app.chip_action','chip_editado',true);
 SELECT count(*) INTO v_expected FROM carblock_maintenance.imei_cleanup_20261225 WHERE cleared;
 -- Não desfaz novas alterações que a equipe realizou após a limpeza.
 IF EXISTS (
 SELECT 1 FROM carblock_maintenance.imei_cleanup_20261225 b
 JOIN public.chips c ON c.id=b.chip_id
 WHERE b.cleared AND (c.imei IS NOT NULL OR c.revision<>b.old_revision+1
    OR c.status::text<>b.old_status OR c.client_id IS DISTINCT FROM b.old_client_id
    OR c.reseller_id IS DISTINCT FROM b.old_reseller_id)
 ) THEN RAISE EXCEPTION 'Dados mudaram após a limpeza. Reversão automática bloqueada; revisar registros individualmente.'; END IF;
 UPDATE public.chips c SET imei=b.old_imei
 FROM carblock_maintenance.imei_cleanup_20261225 b
 WHERE b.cleared AND c.id=b.chip_id AND c.imei IS NULL
   AND c.revision=b.old_revision+1;
 GET DIAGNOSTICS v_restore=ROW_COUNT;
 IF v_restore<>v_expected THEN RAISE EXCEPTION 'Restauração parcial bloqueada.'; END IF;
 INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 SELECT NULL,'imei_limpado_restaurado','chip',chip_id,
   jsonb_build_object('imei',null),jsonb_build_object('imei',old_imei,
    'origem','rollback_tecnico_revisado')
 FROM carblock_maintenance.imei_cleanup_20261225 WHERE cleared;
END $body$;
