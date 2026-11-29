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