# Etapa 3 — Chips M2M

## Escopo e retorno
- Projeto Supabase usado na execução original: `nixzalsoybgnnasddwyw`. **Atualização de conexão em 07/12/2026:** o proprietário confirmou `zebkdaihkkcjikndaduo` como banco correto; as 20 migrations da primeira versão foram confirmadas nesse projeto.
- HEAD inicial confirmado: `59e2e67`, posterior a `b98806b`; ambos permanecem no histórico. Ponto de retorno de código: `59e2e67`.
- Não houve publicação. Etapas 1 e 2 mantidas; apenas navegação/painel, permissão operacional e rótulos da auditoria receberam a integração dos chips.
- O retorno de código não desfaz migrations do banco. Não remover tabelas/histórico automaticamente, sobretudo após cadastros reais; qualquer reversão de banco deve ser avaliada separadamente.

## Entregue
- Tela `/chips`, contagens globais exatas, cinco abas, busca literal por linha/ICCID/IMEI, filtros fornecedor/operadora/carência, ordenação e paginação de 25 registros. Tabela para computador e cards para celular.
- Cadastro/edição; linha e IMEI opcionais em texto, ICCID obrigatório normalizado e único inclusive cancelados. Compra obrigatória para calcular o limite; ICCID aceita até 32 dígitos, sem conversão numérica. Linha/IMEI têm limite técnico de 32 caracteres, observações de 2000.
- Combinação fornecedor-operadora ativa e vinculada validada na criação e ao trocar a combinação; registros antigos continuam legíveis se o fornecedor for posteriormente inativado.
- Datas de compra/ativação locais, limite compra + 90 dias corridos. Alerta padrão explícito de 7 dias, incluindo vencimento no dia atual. Configuração pelo usuário fica para etapa posterior.
- Cadastro começa aguardando ativação. Ativar exige data efetiva; envio de cancelamento registra horário; confirmar/negativar cancelamento exige `em_cancelamento`; não cancelado mantém status com novo evento; reativar exige cancelado e confirmação de efetivação externa.
- Compra não futura; ativação entre compra e hoje; reativação não anterior à data local do cancelamento. Os horários são do registro no sistema, não informados livremente pelo usuário.
- Datas anteriores e os ciclos permanecem no histórico. Ao reativar, a data de ativação atual é atualizada, mas o antes/depois preserva a anterior; os horários do último cancelamento não são apagados. Novo envio inicia outro ciclo, preservando o anterior na linha do tempo.
- Histórico individual imutável com autor identificado, situação anterior/nova, antes/depois e horário de Brasília. Colaboradores ativos podem ler o histórico, sem acesso à auditoria global ou a perfis de outros usuários.
- Vínculo de cliente reservado e vazio: `client_id` não pode ser preenchido nesta etapa. Sem clientes, conferências completas, prazo de 72h úteis, feriados, importação/exportação, PWA, push ou revenda.

## Segurança e concorrência
- `chips` e `chip_history` têm RLS e grants explícitos. Usuários autenticados recebem apenas leitura condicionada ao perfil ativo. Sem acesso anônimo/inativo, sem escrita direta ou exclusão física.
- Escritas via `save_chip`/`chip_action` com `auth.uid()`, validação de perfil ativo, campos permitidos, revisão otimista e trava de registro. Auditoria global e histórico são registrados na mesma transação.
- Trava por linha serializa gravações; o banco exige confirmação do conjunto exato de chips já associados à linha. Surgindo outro cadastro concorrente, a confirmação antiga é recusada. ICCID tem unicidade de banco.
- Edição comum não recebe status, datas de transição, cliente ou ator. Funções internas de trigger não são executáveis pelos usuários.
- Nenhuma chave privada foi adicionada ao código. Verificação de `.env` versionado exibiu somente nomes: `SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `VITE_SUPABASE_PROJECT_ID`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`. São configuração pública; nenhuma service key, senha ou conexão privada está nesse arquivo. A plataforma gerencia `.gitignore` e recusou sua edição; não foi contornada.
- Restam dois avisos de funções SECURITY DEFINER operacionais de chips: acesso intencional e necessário para escrita controlada sem dar escrita nas tabelas. Ambas validam identidade/atividade e auditam. Avisos anteriores de helpers/permissões, rate limit e proteção contra senhas vazadas permanecem fora do escopo; esta última proteção continua desativada na configuração externa.

## Migrations efetivamente aplicadas
1. `20261129204531_45bba25e-929b-467c-94a6-d91fd935010b.sql` — estrutura, índices, leitura, validações, auditoria e operações de chips.
2. `20261129204550_feebf2ea-940b-4da7-87ed-dfedbef5fc72.sql` — revoga chamadas diretas de funções internas.
3. `20261129205204_1e0eed9a-61e7-4074-97a8-3b865ab93df5.sql` — rotina temporária, restrita à conta de testes, com rollback obrigatório.
4. `20261129205221_d419c0bc-ea0b-449a-a963-ce0e60457b08.sql` — rotina de teste passa a SECURITY INVOKER, sem privilégio elevado.
5. `20261129205310_46a9ee0b-0076-4fd6-b092-708ada2e6fd2.sql` — remove a rotina temporária após testes.
6. `20261129205401_8db9237b-f6f2-44a3-895a-ceef15b96f08.sql` — reforça tipos texto e coerência da reativação.

Não há migrations pendentes; nenhuma rotina temporária de testes permanece exposta.

## Testes executados
- **25 testes locais**: regras de chips, datas/90 dias/7 dias, normalização, permissões, restrições de edição, confirmação explícita de linha repetida e ação não cancelado; regressões das etapas anteriores e correspondência de rotas. Os três testes de controles usam respostas isoladas, não são evidência de gravação real.
- **34 testes reais de integração** no Supabase: 15 da etapa 1, 10 da etapa 2 e 9 da etapa 3. Os 9 de chips foram novamente executados após os reforços finais.
- **SQL transacional real** (`supabase/tests/etapa3.sql`): CRUD, vínculos, zeros/precisão, unicidade inclusive cancelados, confirmação atualizada de duplicidade, coerência de datas, transições, revisão concorrente, carência, paginação, RLS de colaborador, histórico e auditoria. Resultado `ETAPA3_OK`, exceção intencional que desfaz a transação. Reforços de tipos texto e reativação testados separadamente: `ETAPA3_DATAS_TEXTO_OK`, também com rollback.
- **Dois testes reais simultâneos** (`src/test/integration/chip-concurrency.mjs`): duas gravações por linha e duas por ICCID. Segunda gravação aguardou aproximadamente 4,3 e 4,2 segundos pela primeira; todas foram revertidas. A rotina auxiliar e a conta de teste foram removidas.
- **Build/typecheck**: verificados pelos registros automáticos da plataforma, sem execução manual desses comandos.
- **Navegador**: `/chips` sem sessão redirecionou para `/auth` em 1280×1800 e 390×844, sem erros de execução nem rolagem horizontal.

## Limitação da verificação visual
A plataforma não disponibiliza uma sessão de navegador para este Supabase externo. Não foi usado nem solicitado o login do administrador, e não se contornou essa restrição. A tela autenticada de chips, seu layout com registros e o fluxo completo de salvar pela interface **não foram verificados em navegador autenticado**; as operações foram verificadas de verdade pelo banco e pelos testes de integração. A revisão visual autenticada desktop/mobile aguarda o teste do usuário.

## Estado final dos dados
Conferência após testes: **0 chips, 0 fornecedores, 0 eventos em chip_history, 0 eventos globais de chips e 10 operadoras**. Nenhum dado de negócio fictício permaneceu. As regressões da etapa 1 geraram eventos reais de auditoria de contas temporárias; eles permanecem append-only, como exigido. Contas temporárias foram removidas; o administrador real não foi alterado.

Arquivos principais: `src/lib/chip-rules.ts`, `src/lib/api/chips.server.ts`, `src/lib/api/chips.functions.ts`, `src/routes/_authenticated/chips.tsx`, `src/components/app/ChipDialogs.tsx`, testes e migrations acima. Tipos Supabase e árvore de rotas foram atualizados automaticamente.