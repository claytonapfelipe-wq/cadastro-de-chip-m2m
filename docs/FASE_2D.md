# Agenda e tarefas em vários aparelhos

A publicação do site atualiza a interface e o receptor de push. O envio em segundo plano depende de uma migração e de um processo agendado separado. Sem a migração, o aplicativo mantém os ajustes locais. Valores locais antigos só passam à conta quando o usuário os salva novamente.

## Ativação

1. Pelo fluxo de migração do repositório, aplicar apenas `supabase/migrations/20261226120000_reminder_sync.sql` depois das fases 2A e 2B. Conferir o projeto `zebkdaihkkcjikndaduo`. O SQL não habilita envios por padrão.
2. Em um executor de servidor confiável, instalar as dependências com Bun 1.3.11 e `bun install --frozen-lockfile`. Configurar no cofre desse executor `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_SERVICE_ACCOUNT_B64` e `CARBLOCK_ORIGIN` (origem HTTPS publicada, sem caminho). Nunca gravar credenciais no repositório ou em variáveis VITE.
3. Agendar `bun scripts/reminder-push.ts` a cada minuto na raiz do projeto. Usar uma única instância e monitorar falhas pelo código de saída. Manter o agendador da fase 2A para gerar os avisos internos da agenda.
4. Em cada aparelho de homologação, autorizar notificações. Em Minha agenda, abrir Preferências e consentir com o push da conta. Em Tarefas comigo, definir um intervalo. Verificar o recebimento com a janela fechada, o destino do clique e o cancelamento ao devolver a tarefa. Confirmar que outra conta não recebe nada. Para interromper os disparos, parar o processo agendado.

## Limites

As preferências da agenda são lidas na abertura e ao recuperar o foco. As tarefas atualizam a cada minuto com o sistema visível. O horário da agenda usa São Paulo. A prioridade organiza o sino e não antecipa envios. O agendador agrupa avisos por aparelho e destino, considera avisos pessoais não lidos dos últimos cinco minutos e reserva antes de enviar. Falhas após a reserva podem perder aquela ocorrência. Não há repetição automática da mesma reserva. A desativação não retira mensagens já encaminhadas ao Firebase.

## Teste isolado

O teste `supabase/tests/reminder-sync.mjs` usa PostgreSQL em memória com @electric-sql/pglite instalado em ambiente de teste separado. Executar a partir da raiz sem conectar ao banco de produção.
