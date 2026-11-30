# Homologação de titularidade
Não aplicar em produção nem mesclar na main.
## Ordem
1. Criar ambiente Supabase isolado, com dados fictícios e as migrações anteriores já aplicadas. Registrar versão e backup restaurável.
2. Aplicar 20261130000100_customer_holder_reason.sql.
3. Aplicar 20261130000200_guard_chip_holder_status.sql.
4. Aplicar migrações posteriores desta branch em ordem cronológica. Só então disponibilizar a versão correspondente da aplicação.
## Verificação
Pipeline 46328393194, commit 84efa431bad304ed414719d73b07dda6ae863883: build, tipagem e 51 testes unitários aprovados. Não comprova execução SQL.
Em homologação, com usuário ativo e registros fictícios: criar vínculo, verificar um evento de chip; transferir e conferir IDs anterior/novo, motivo, ator e horário; repetir com destino inativo, revisão obsoleta e motivo ausente, confirmar ausência de alterações e de novos eventos; desvincular e conferir histórico. Cancelar e tentar vincular/transferir/desvincular; confirmar manutenção do vínculo. Repetir após confirmação de reativação. Reativação solicitada depende da implementação do estado no enum e no ciclo de vida; não simular como ativo.
## Reversão
Suspender escritas, voltar aplicação ao commit anterior e restaurar definições de funções/gatilhos a partir do backup de esquema pré-migração. Remover apenas os gatilhos e funções novos, em ordem inversa de dependência, por migração compensatória revisada; restaurar audit_chip a partir da definição capturada antes da alteração. Não apagar históricos nem restaurar backup de dados sobre registros novos. Testar reversão em clone isolado. Se houver eventos posteriores, preservar todos; não reverter titularidades automaticamente.
## Promoção
Exigir integração SQL aprovada, revisão de RLS e permissões, teste de rollback e confirmação do responsável. Não há ambiente de homologação identificado ou autorizado neste trabalho.

## Busca de linhas
A busca aceita MSISDN, ICCID e IMEI. IMEI completo: 15 dígitos; separadores são removidos. MSISDN aceita DDI 55 e formatação; ICCID preserva zeros e prefixos. Aplicar 20261130000400_assignment_search_imei.sql após as migrações de titularidade. Em homologação, conferir resultados com identificadores formatados e não formatados, paginação e RLS. Para reversão, restaurar a definição anterior de list_chips capturada no backup de esquema. Nenhum dado cadastral é alterado.

## Reativação solicitada
Aplicar 20261130000500_reactivation_enum.sql e confirmar a transação antes de 20261130000600_reactivation_lifecycle.sql. Validar pedido em cancelado, confirmação somente após pedido, datas e histórico; tentar transferência durante a espera e verificar ausência de alteração. Conferir contagens e filtros. Reversão: restaurar funções anteriores e versão anterior da aplicação somente após tratar linhas pendentes com operação auditada; não remover valores do enum nem colunas com dados. Nunca apagar histórico. Estado administrativo inativo permanece reservado; a guarda de titularidade rejeita qualquer estado fora de ativo/aguardando.

## Importação com cliente
Aplicar 20261130000700_import_customer.sql após as anteriores. Testar nome exato, documento formatado, homônimos, cliente inativo e inexistente, mudança entre prévia e confirmação, lote sem confirmação e duplicidade de ICCID. Cada linha usa o savepoint existente: falha no vínculo reverte o cadastro daquela linha. Reversão: restaurar definições anteriores de preview_import_rows e import_chips, depois remover apenas a função resolve_import_customer; preservar históricos e lotes. O motivo de importação usa a opção existente 'outro'.
