# CarBlock M2M — Fase 2A: agenda pessoal e avisos internos (25/12/2026)

## Escopo implementado
- Mantida a página **Minha agenda**, com opções de lembrete por data e hora (São Paulo), repetição semanal/mensal, intervalo entre avisos de 15 min a 24h, limite de 1 a 20 avisos, sem envio externo.
- O botão **Concluir** utiliza `set_task_status` (antes chamava uma função de edição sem alterar a situação). A rotina semanal/mensal é renovada pelo trigger já existente.
- O botão de **Cancelar** substitui exclusão física: altera a situação para `cancelada`, registra autor e data e mantém o histórico auditável.
- Lembretes pessoais não entram mais em `my_tasks` nem no total coletivo; a leitura de `daily_tasks` é restrita pelo proprietário mesmo para o administrador. As RPCs críticas de operação não podem assumir, finalizar nem modificar lembretes de outro usuário.
- O aviso interno cria `admin_notices` com `private_notice=true` e uma linha direcionada em `admin_notice_reads` (sininho), além do `realtime_pings` ao proprietário. `list_admin_notices` exclui avisos pessoais do painel administrativo.
- `pg_cron` `carblock_lembretes_pessoais_minuto` a cada minuto usa travas/advisory lock e `FOR UPDATE SKIP LOCKED`, máximo 60 lembretes por rodada. Envia até o limite configurado; sem duplicar destinatários para uma mesma execução.
- O agendador não é executável diretamente por colaboradores nem anon.
- `realtime.ts` invalida também as consultas de agenda pessoal.

## Verificações
- Migração Supabase aplicada com sucesso (`fase2a_lembretes_pessoais_20261225`).
- Teste SQL transacional de criação, data/hora, isolamento de usuários, conclusão, geração da próxima recorrência e reversão automática da transação, sem manter registros.
- Teste SQL transacional de disparo de lembrete, criação de aviso privado e destinatário no sininho, contador de disparos e reversão automática, sem envio real ao usuário.
- Cron ativo com programação `* * * * *`; `dispatch_personal_reminders` negado a `anon` e `authenticated`.
- Testes CI: build, TypeScript e testes unitários devem estar verdes para merge.
- Não há testes reais com PWA fechado ou entrega externa; esses precisam de homologação.

## Backups e limitações
- Código original preservado na branch `backup/fase2-lembretes-20261225`.
- SQL original armazenado nos arquivos `docs/F2_*.sql` da branch de backup.
- Migração aditiva e historicamente segura; script para parar o novo agendador no backup.
- **Não há confirmação de backup integral restaurável do PostgreSQL**. Não executar drop de dados ou restauração destrutiva automática.

## Próximas etapas da Fase 2
- Tela de edição e reprogramação dos próprios lembretes, com justificativas e histórico.
- Preferências por colaborador, avisos de tarefas da equipe e do administrador com destinatário, intervalos e prioridades.
- PWA fechado e push de fato, respeitando consentimento e horários; e-mail/WhatsApp devem ser integrados na Fase 3.
- Avaliar alerta persistente ao atingir quantidade máxima de avisos e situação ainda pendente.

## Operação
- Não cria, cancela ou completa tarefas reais durante o deploy: migração somente acrescenta colunas/funções e agendador.
- O sistema precisa ser publicado manualmente pelo proprietário após integrar GitHub; não chamar Lovable.
