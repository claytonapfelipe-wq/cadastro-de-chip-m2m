# CarBlock M2M — Fase 1: auditoria de unicidade (25/12/2026)

**Status:** auditoria somente leitura concluída. Nenhuma restrição nova aplicada; não há autorização técnica para excluir, unir ou substituir dados duplicados. **Fase 1 ainda não aprovada para encerramento:** há decisões funcionais sobre IMEI e e-mails compartilhados.

## Dados e proteções atuais

- `public.chips`: 3.444 registros; `iccid` com `UNIQUE (iccid)`, zero ICCIDs vazios e zero valores repetidos após normalização básica (trim/lower); `id` é chave primária UUID.
- `public.customers`: 524; `id` chave primária, documento `UNIQUE (document)`.
- `public.resellers`: 14; `id` chave primária.
- `public.profiles`: 6; `id` chave primária; índices únicos de `lower(email)`, `lower(username)` e CPF não nulo.
- Endereços de e-mail: sem duplicatas dentro de `customers`, `resellers` ou `profiles`; 10 e-mails repetem **entre** clientes e revendedores, o que pode ser contato legítimo da mesma empresa. Nenhuma exclusão foi feita.
- IMEI: 402 chips com IMEI vazio/nulo; 55 grupos de IMEI repetido (62 ocorrências além de uma por grupo). **46 desses grupos têm mais de um chip com status ativo.** É indispensável analisar operações reais antes de impor qualquer unicidade.
- ICCID e ID **não precisam de novo índice único**: banco já impõe a restrição apropriada.

## Orientação técnica

1. **Não criar `UNIQUE(imei)` agora**: a migração falharia ou criaria bloqueios nos 55 grupos existentes. Alguns IMEIs podem representar reutilização de equipamento, substituição ou cadastro incorreto. Manter histórico e levar grupos à revisão por usuário autorizado.
2. **Não criar unicidade global de e-mail** entre clientes, revendedores e colaboradores sem decidir se o mesmo endereço pode representar contatos em mais de um contexto (existem 10 casos).
3. Para `customers.email` e `resellers.email`, antes de qualquer `UNIQUE(lower(trim(email)))`, decidir se duas pessoas/empresas podem compartilhar contato financeiro ou operacional. Nenhuma duplicidade intratabela encontrada no levantamento.
4. Avaliar regras mais úteis que uma unicidade simples: p.ex. sinalizar IMEI ativo simultaneamente em vários chips, sugerir conferência, exigir justificativa para exceção e manter trilha de quem autorizou.
5. Validar campos de origem de chips (`IMEI` e `ICCID`) e identificadores de usuário sem alterar registros antigos automaticamente.
6. Confirmar necessidade de normalização de documentos e e-mails, considerando dados vazios, diferenças de maiúsculas, espaços e contatos compartilhados.
7. Implantar correções **somente** após aprovação de uma regra por entidade, com backfill revisado, backup verificado, migrações testadas e rollback sem perda de histórico.

## Decisões específicas pendentes

- **IMEI:** permitir equipamento associado a vários chips históricos, mas bloquear mais de uma linha ativa por IMEI? Ou permitir mais de uma linha ativa se representar equipamento multichip? A auditoria não pode inferir a regra dos contratos/instalações.
- **E-mail:** permitir um mesmo e-mail de contato em vários clientes/revendedores relacionados? Recomendação técnica: sim, com identificadores de CPF/CNPJ e acesso separados; o email deve ser canal de contato, não chave primária.
- **Revisão dos 55 grupos de IMEI:** apresentar cada caso em uma tela administrativa para decidir manter, corrigir ou justificar; jamais unir automaticamente.

## Fase 0.1 concluída anteriormente

PR #52, commit `81670cbb9e9bc81d6c6455b9e935fda519e3c341`: segurança em RPCs de tarefa e fila de envio, horários ajustados, auditoria por consultas de leitura. Backup de funções e plano de reversão em `backup/fase01-seguranca-20261225`. Não foi verificada a existência de backup completo e restaurável do PostgreSQL (ferramentas atuais não oferecem inventário dessa configuração), portanto **rollback real não foi ensaiado**.

## Observações sobre segurança

O Supabase mantém avisos para funções públicas de configuração (`firebase_web_config`, `firebase_web_public`, `marca_publica`) que podem ser destinadas à tela de login; revisá-las antes de revogar acesso. Aviso do Auth sobre proteção contra senhas vazadas exige ajuste administrativo em Supabase Auth. Não modificar settings manualmente na Fase 1 sem homologação.

## Próxima entrega sugerida

Preparar relatório administrativo dos grupos repetidos, sem expor dados pessoais indiscriminadamente; definir a regra de negócios para IMEI e e-mail; criar migrações incrementais e testes, sem mexer em dados reais até a autorização.
