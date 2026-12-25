-- Estado anterior da Fase 0.1, referência 25/12/2026.
-- Aplicar SOMENTE após avaliação de impacto e confirmação de integridade.
-- Restaurar também as definições SQL originais em docs/sql_backup_fase01_20261225.sql.
SELECT cron.alter_job(2, schedule => '17 9-17/2 * * 1-5');
SELECT cron.alter_job(3, schedule => '5 9 * * 1-5');
-- Antes da correção, várias funções eram executáveis por authenticated.
-- A reversão de GRANT restaura acessos potencialmente inseguros; utilizar apenas em
-- emergência e com mitigação, nunca como rotina automática.
-- GRANT EXECUTE ON FUNCTION public.mark_notification_sent(bigint,boolean,text) TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.dispatch_email_queue(integer) TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.enviar_fila_email(integer) TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.reconcile_email_dispatch() TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.alertar_tarefas_pendentes(uuid) TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.bridge_secret_ok(text) TO authenticated;
-- GRANT EXECUTE ON FUNCTION public.chips_ativar_no_vinculo_revendedor() TO authenticated, anon;
-- OBS: nenhuma execução de rollback/restore foi realizada em produção.
