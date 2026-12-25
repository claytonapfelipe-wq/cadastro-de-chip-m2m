# CarBlock M2M — Fase 0: auditoria inicial (somente leitura)
Data de referência: 25/12/2026. Fuso de negócio: America/Sao_Paulo.

> Escopo: inventário de tarefas, notificações, e-mail, usuários, permissões e automações. Não foram alterados registros, funções, políticas, jobs, tabelas nem status de chips. Resultados de consultas SQL são retratos do momento da leitura.

## 1. Ponto de referência e recuperação

- GitHub: branch `backup/fase0-auditoria-inicial-20261225` criada a partir de `28ad3e54c94ab1fe6a83444f6895c416f9f85ff4`.
- A branch preserva o **código anterior**. **Não é um backup de dados do PostgreSQL.**
- Projeto Supabase: `zebkdaihkkcjikndaduo`, status `ACTIVE_HEALTHY`, PostgreSQL 17, região `sa-east-1`.
- Migrações listadas: 212.
- Backup gerenciado, retenção e recuperação por ponto no tempo do Supabase: **não verificados** por falta de operação de consulta disponível na conexão atual. Exigir verificação administrativa e ensaio de restauração em ambiente isolado antes de migrar esquemas críticos.
- Não realizar rollback automático em produção se ele puder apagar registros legítimos gerados após a mudança.

## 2. Inventário do que já existe

**Tarefas:** tabela `daily_tasks`; funções `my_tasks`, `my_personal_tasks`, `save_task`, `create_personal_task`, `update_personal_task`, `delete_personal_task`, `claim_task`, `release_task`, `set_task_status`, `complete_task_with_result`, `sync_daily_tasks`, `alertar_tarefas_pendentes` e rotinas correlatas. Frontend `src/lib/api/tasks.server.ts` / `tasks.functions.ts`.

**Avisos e push:** `app_settings`, `admin_notices`, `admin_notice_reads`, `realtime_pings`, `push_devices`, `notification_outbox`, `notification_dispatch`, `src/lib/notifications.ts` e `src/lib/realtime.ts`. Firebase configurado; tokens/segredos não reproduzidos.

**E-mail:** configuração SMTP Hostinger no banco e tela `src/routes/_authenticated/configuracoes/email.tsx`; função `send-email` do Supabase está ACTIVE, com `verify_jwt=false` e uma validação customizada de segredo na requisição. Funções de fila e reconciliação `dispatch_email_queue`, `enviar_fila_email` e `reconcile_email_dispatch`. Necessário teste autenticado de ponta a ponta sem envio não autorizado.

**Perfis:** funções e `user_roles` com papéis `administrador` / `colaborador`; permissões frontend definidas em `src/lib/user-rules.ts`; RLS em tabelas principais.

## 3. Retrato da produção

- 6 perfis cadastrados; 5 ativos.
- 1 administrador e 5 perfis de colaborador atribuídos. Os totais de papéis não distinguem por si os usuários ativos.
- 6 dispositivos push com `active=true`; não prova entrega quando o PWA está fechado.
- 112 tarefas: 111 pendentes e 1 concluída; 111 pendentes com vencimento anterior à data local consultada; nenhuma pessoal, atribuída ou assumida no momento da consulta.
- 70 registros de saída de e-mail: 68 marcados `enviado`, 2 `falhou`; ambas as falhas armazenam erro de encerramento inesperado de TLS (`close_notify`). "Enviado" no banco não comprova entrega na caixa postal.
- 4 rotinas pg_cron ativas: `avisos_estoque_2h`, `alerta_tarefas_2h`, `tarefas_do_dia`, `envio_email_5min`. O banco está configurado em UTC.
- Nos 14 dias consultados: avisos de estoque 60 execuções bem-sucedidas e 4 falhas; tarefas pendentes 50 sucessos; tarefas diárias 10 sucessos; e-mail 2792 sucessos de job. Sucesso da rotina não comprova entrega de notificação ou conclusão de tarefa.

## 4. Achados e prioridades

### P0 — Segurança / integridade (revisão técnica prioritária antes da expansão)

1. **Identidade do operador declarada pela própria chamada:** RPCs `claim_task`, `release_task`, `set_task_status`, `complete_task_with_result`, `sync_daily_tasks` e outras usam parâmetro `p_actor` com `coalesce(p_actor,auth.uid())`. Algumas verificam que o ator informado está ativo, mas não que é o usuário autenticado. Estão executáveis por `authenticated` e são `SECURITY DEFINER`. Isso **sugere risco de executar ações em nome de outro usuário** por chamada RPC direta; exige revisão e correção de autorização no banco. Não houve teste exploratório.
2. **Estado de envio de e-mail modificável por RPC:** `mark_notification_sent` é `SECURITY DEFINER`, executável por `authenticated`, e a definição não contém validação explícita do usuário. Precisa ser restrita ao processo de envio confiável; verificar outras RPCs de fila.
3. **Advisor de segurança:** 4 funções `SECURITY DEFINER` executáveis pelo perfil anônimo, incluindo `chips_ativar_no_vinculo_revendedor()` e três funções públicas de configuração. Diferenciar funções intencionalmente públicas de funções internas. Referência: https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable .
4. **RLS de histórico:** `audit_log` possui política para administrador e política adicional para usuário ativo. Avaliar se a leitura ampla está de acordo com os perfis aprovados.
5. **Função de envio SMTP:** Edge Function `send-email` com verificação JWT desativada, mas protegida por cabeçalho de segredo validado no banco. Não presumir acesso público não autorizado; auditar arquitetura, privilégio do verificador, gestão/rotação do segredo e limitação de taxa.

### P1 — Operação e confiabilidade

6. **Backlog de tarefas:** 111 pendentes e vencidas, nenhuma assumida. Auditar se são pendências ainda reais ou tarefas que não foram reconciliadas quando o estado do chip foi alterado.
7. **Avisos de estoque:** falhas de dezembro registraram `scope='pessoa'` e `channels={'sistema'}`, valores rejeitados pelas constraints atuais, que aceitam `scope IN ('todos','um')` e canais `push`, `web`, `email`. O job executou com sucesso depois, mas verificar alinhamento atual antes de confiar na rotina.
8. **Fuso do agendador:** banco UTC; `tarefas_do_dia` configurado para `09:05 UTC` (aprox. 06:05 em São Paulo), apesar do expediente local começar às 09:00. `alerta_tarefas_2h` inicia às 09:17 UTC (aprox. 06:17 local). Revisar horários reais e evitar disparos fora da jornada.
9. **Divergência de janelas:** `app_settings.jornada` registra pausa 13:00–14:00, enquanto a nova proposta prevê canais externos 09:00–12:00 e 13:00–18:00. Requer conciliar regra de expediente com janela de envios; não alterar silenciosamente.
10. **E-mail:** duas falhas com TLS encerrado abruptamente; validar entrega, retries, deduplicação e rastreabilidade.
11. **Push:** 6 tokens ativos; faltam testes controlados com diferentes usuários, sessões e PWA fechado.

### P2 — Adequação às decisões de negócio

12. **Sem lembrete pessoal criado:** a arquitetura prevê tarefas pessoais, mas nenhum registro pessoal existe hoje.
13. **Histórico pessoal:** `delete_personal_task` realiza `DELETE` físico das tarefas pessoais pendentes; conflita com a regra futura de preservar histórico completo. Propor arquivamento/inativação auditável.
14. **Ausência de lembretes por hora e preferências individuais de repetição:** `daily_tasks.due_date` é do tipo `date`, sem campo de hora de disparo; as rotinas atuais são globais. Requer extensão com data/hora, recorrência e configuração por usuário.
15. **Atribuição:** `claim_task` pode substituir o responsável anterior, registrando reatribuição; nova regra deverá definir reserva concorrente e proibir tomada indevida quando já atribuída.
16. **API oficial e QR WhatsApp:** nenhuma estrutura operacional de integração WhatsApp foi confirmada nesta Fase 0; desenvolver adaptadores e gestão de opt-in apenas após decisão técnica e homologação.

## 5. Próximos passos propostos — **não executados**

1. Validar backup real do PostgreSQL e ensaiar restauração em ambiente isolado; confirmar retenção.
2. Após autorização, corrigir checagens de identidade nas RPCs e limitar operações de mensageria ao serviço confiável.
3. Auditar backlog e cron, propor ajuste de fusos e contratos de notificação.
4. Homologar envio SMTP e push com usuários/testes autorizados, sem disparos automáticos aos clientes.
5. Fazer levantamento de duplicidades e constraints antes da Fase 1 de unicidade.
6. Fazer PR, executar CI e testes de permissões/integração; somente então aplicar correções aprovadas. Publicação no Lovable será manual pelo proprietário.

## 6. Estado e verificação

- Fase 0: auditoria somente leitura do Supabase/GitHub, concluída como diagnóstico inicial; nenhuma operação de correção.
- Snapshot do código: criado.
- Backup gerenciado do banco e rollback testado: **pendente de confirmação**.
- Testes invasivos, envio de mensagens, mudanças de status de chips e alterações na produção: **não executados**.
- Próxima fase condicionada a aprovação expressa.
