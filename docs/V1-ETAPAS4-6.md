# Primeira versão — entrega sequencial das etapas 4 a 6

Não publicar. Preservar o administrador e todos os dados existentes. Etapa 3 já concluída em `c1747e0`.

## Etapa 4 — Clientes
- Retorno anterior ao módulo: `c1747e0`.
- Cadastro com nome/razão social, e-mail, CPF/CNPJ validado por dígitos verificadores e único normalizado, telefone obrigatório. Inativação preserva os vínculos.
- Um cliente pode ter vários chips/veículos. O chip armazena somente o vínculo atual e os dados do veículo desse vínculo; linha, ICCID, IMEI e datas são derivados do próprio chip, nunca copiados no cliente.
- Vincular, desvincular e transferir com confirmação, revisão do chip, expectativa do cliente anterior e locks de chip/clientes ordenados. Chip cancelado deve ser reativado antes de receber novo vínculo.
- Histórico operacional imutável para os dois clientes e chip na mesma transação. Escrita direta negada; RPCs verificam usuário ativo. CPF/CNPJ permanece único mesmo inativo.
- Testes executados: 29 locais, incluindo 4 de clientes e regressões. SQL real terminou com `ETAPA4_OK` (exceção intencional/rollback de todos os dados), verificando CRUD, documentos, vínculos, transferência, históricos, revisão concorrente, inativação e RLS.
- Migrações: estrutura de clientes/histórico e integração com chips; índice de histórico; reforço de formato do documento. Nenhum cliente/chip/fornecedor fictício persistiu.

## Limitação de navegador
A sessão do Supabase externo não é disponibilizada pela plataforma. Verificação visual autenticada continua indisponível; não solicitar senhas nem se passar pelo administrador. Fluxos de negócio são testados diretamente no banco e em integração real com colaboradores temporários removidos ao final.

## Etapa 5 — Conferências
- Retorno anterior ao módulo: `3c78ffe` (clientes).
- Lista automaticamente todos os chips `em_cancelamento`, com busca, filtros operadora/fornecedor/prazo, ordenação e contagens. Tempo restante e atraso expressos em horas úteis; horário do prazo em Brasília.
- **Interpretação autorizada:** 72 horas corridas dentro de dias úteis, 24 horas por dia útil, sem janela de expediente. Sábados, domingos e feriados nacionais são ignorados. Um envio no sábado começa a consumir prazo à meia-noite da segunda-feira útil seguinte.
- Base de feriados calculada para qualquer ano suportado (1900–9998): 1/1, 21/4, 1/5, 7/9, 12/10, 2/11, 15/11, 25/12, 20/11 a partir de 2024 e Sexta-feira da Paixão calculada pela Páscoa. Carnaval, Corpus Christi e outros facultativos não entram automaticamente. Feriados locais não são adicionados automaticamente.
- Ajustes de datas nacionais somente por administrador ativo; revisão otimista de feriado e calendário. Alterações recalculam os prazos pendentes. Conferências anteriores preservam o prazo e a revisão do calendário usados na ocasião.
- Cancelado, Não cancelado (continua pendente sem alterar envio/prazo) e Reativar, com confirmação de efetivação externa, autor e timestamp. Não envia comandos à operadora.
- Locks de calendário/chip e revisão impedem confirmação concorrente desatualizada; histórico imutável e auditoria no mesmo transaction. Confirmações antigas na tela de chips também passaram a gerar histórico de conferência.
- Testes executados: 35 locais, incluindo 6 casos de dias úteis/feriados/virada de ano e regressões. SQL real `ETAPA5_OK`, com rollback, verificou resultados de sucesso, prazo preservado, versão desatualizada, feriados futuros/facultativos, revisão administrativa e snapshots históricos.

## Etapa 6 — Importação e exportação
- Implementação preservada no commit `ef793bd`; o ponto de retorno anterior à etapa é `4ece986`.
- Importação XLSX/XLS/CSV com limite de 10 MB/10.000 linhas, seleção de aba e cabeçalho, mapeamento posicional, fornecedor/operadora padrão ou por coluna, prévia paginada, validação no banco, confirmação explícita e lotes idempotentes de até 200 linhas.
- ICCID, MSISDN e IMEI permanecem texto; apóstrofos/espaços são normalizados. Números inseguros ou com risco de arredondamento são rejeitados. Datas Excel, ISO e pt-BR são convertidas; última conexão usa Brasília quando não houver fuso informado.
- Exportações filtradas de chips, clientes, fornecedores e conferências em XLSX, DOCX e TXT, até 10.000 registros. Identificadores são células de texto; fórmulas não são geradas. A preparação é auditada com ator, filtros, formato e quantidade.
- Migrações versionadas: `20261129211219_3e4fc7ee-fda7-4878-8e46-a17e9c719c89.sql`, `20261129211252_230ebda8-2964-4e70-a7c3-cd989f5d617f.sql` e `20261129211454_d0560dbb-2814-42fd-91ad-d47669b3882c.sql`. O teste transacional está em `supabase/tests/etapa6.sql` e termina intencionalmente com rollback.
- Verificação desta retomada: 58 testes locais aprovados em 9 arquivos, typecheck e build sem erros; acesso anônimo a `/importacao` redirecionou ao login em desktop e mobile, sem erros de console. O scanner de dependências ficou sem vulnerabilidades conhecidas após atualizações e ajustes de tipagem do Zod 4.
- Limitações desta retomada: sem credencial administrativa ou sessão do banco externo, não foi possível repetir `ETAPA6_OK`, consultar advisors do banco, remover a eventual conta fixture `etapa3sql_%` ou verificar autenticado o fluxo visual de importação/exportação. Nenhuma senha foi solicitada. O scanner básico informou que as verificações de banco não se aplicaram; não houve análise profunda de código.

## Atualização de conexão — 07/12/2026
- O proprietário confirmou `zebkdaihkkcjikndaduo` como banco correto. A conexão gerada e `supabase/config.toml` apontam para esse projeto; nenhum banco adicional foi criado.
- Consulta real ao projeto confirmou as 20 migrations, de `20261129195403` a `20261129211454`, e as tabelas operacionais das etapas 1 a 6. As tabelas de conferências e feriados são `conference_history`, `holiday_calendar` e `national_holidays`.
- O teste transacional real terminou com `ETAPA6_OK` e rollback no banco correto. A conferência posterior encontrou 0 chips, fornecedores e lotes temporários desse teste.
- A única conta fixture `etapa3sql_%` foi removida pela administração server-side; o administrador real permaneceu ativo. Nenhuma senha foi solicitada ou registrada.
- Migração `20261207024720_570299c5-43b3-42ab-ae53-3048a1eeca1a.sql`: revoga chamadas públicas, anônimas e autenticadas da rotina interna de evento `rls_auto_enable()`, sem alterar a proteção automática de RLS.
- Linter após a correção: 17 achados preexistentes — `login_attempts` sem política por ser acessada somente no servidor, 15 RPCs SECURITY DEFINER operacionais intencionais com validação de usuário ativo e proteção contra senhas vazadas desativada. Esta última exige ajuste manual nas configurações de Authentication.
- A verificação visual autenticada de chips e importação/exportação continua indisponível: o backend Supabase é gerenciado pelo usuário e a plataforma não emite sua sessão de navegador. Não se deve pedir credenciais para contornar essa limitação.