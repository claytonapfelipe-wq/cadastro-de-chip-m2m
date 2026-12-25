# Agenda e tarefas em vários aparelhos

A publicação do site atualiza a interface e o receptor de push. O envio em segundo plano depende de uma migração e de um agendador no Supabase. Sem a migração, o aplicativo mantém os ajustes locais. Valores locais antigos só passam à conta quando o usuário os salva novamente.

## Ativação

1. Pelo fluxo de migração do repositório, aplicar apenas `supabase/migrations/20261226120000_reminder_sync.sql` depois das fases 2A e 2B. Conferir o projeto `zebkdaihkkcjikndaduo`. O SQL não habilita envios por padrão.
2. Instalar a Edge Function com `supabase functions deploy reminder-push --project-ref zebkdaihkkcjikndaduo` a partir da raiz do repositório. O gateway usa a configuração de `supabase/config.toml`. A própria função exige um ticket de uso único válido por 90 segundos. A conta de serviço Firebase vem do segredo FIREBASE_SERVICE_ACCOUNT_B64 ou da função firebase_service_account já usada pelo aplicativo.
3. Aplicar `supabase/migrations/20261226121000_reminder_cron.sql` no mesmo projeto. Manter o agendador da agenda da fase 2A. O novo trabalho carblock_push_minuto verifica a fila a cada minuto e só chama a Edge Function se houver avisos elegíveis. Não executar scripts/reminder-push.ts em paralelo.
4. Em cada aparelho de homologação, autorizar notificações. Em Minha agenda, abrir Preferências e consentir com o push da conta. Em Tarefas comigo, definir um intervalo. Verificar o recebimento com a janela fechada, o destino do clique e o cancelamento ao devolver a tarefa. Confirmar que outra conta não recebe nada. Para interromper os disparos, usar `select cron.alter_job(job_id := jobid, active := false) from cron.job where jobname = 'carblock_push_minuto';`.

## Limites

As preferências da agenda são lidas na abertura e ao recuperar o foco. As tarefas atualizam a cada minuto com o sistema visível. O horário da agenda usa São Paulo. A prioridade organiza o sino e não antecipa envios. O agendador agrupa avisos por aparelho e destino, considera avisos pessoais não lidos dos últimos cinco minutos e reserva antes de enviar. Falhas após a reserva podem perder aquela ocorrência. Não há repetição automática da mesma reserva. A desativação não retira mensagens já encaminhadas ao Firebase.

## Teste isolado

O teste `supabase/tests/reminder-sync.mjs` usa PostgreSQL em memória com @electric-sql/pglite instalado em ambiente de teste separado. Executar a partir da raiz sem conectar ao banco de produção.


O teste `deno test supabase/tests/reminder-edge.ts` simula o Firebase, sem acessar a rede. O teste SQL usa substitutos locais para pg_cron e pg_net. Em produção, conferir o estado do trabalho e os códigos HTTP sem mostrar os tickets ou tokens.

```sql
select jobname, active, schedule from cron.job where jobname='carblock_push_minuto';
select t.issued_at, t.consumed_at is not null as autorizado, r.status_code
from public.reminder_ticks t left join net._http_response r on r.id=t.request_id
order by t.issued_at desc limit 10;
```

Sem avisos pendentes é normal a segunda consulta ficar vazia.
