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