# Recuperação da carteira de clientes

O marco anterior à Fase 1 é a tag Git `recuperacao/fase1-b370233`. O esquema privado `recovery_b370233` no projeto Supabase contém uma cópia transacional das tabelas públicas e das definições das funções públicas anteriores às migrações. A cópia tem 845 clientes, 3.445 chips e 14 AirTags. Não inclui Auth, Storage, políticas, índices ou uma cópia externa do projeto. Os dados são confidenciais. Não exponha o esquema na API.

## Reverter a interface

1. Abra uma branch a partir da main atual. Reverta o commit de interface da Fase 1 com git revert. Use a tag para comparar os arquivos anteriores. Preserve alterações posteriores e o histórico publicado.
2. Execute os testes, a verificação de tipos e a compilação antes de integrar a reversão.
3. As migrações são aditivas. A versão anterior pode continuar usando os preços líquidos salvos. Confira os descontos e as datas vigentes antes de reabrir edições de planos.

## Se o problema estiver no banco

Preserve primeiro os dados atuais. Em ambiente isolado compare cada registro por ID e revisão, incluindo o histórico posterior ao marco. Para inspecionar as definições anteriores como proprietário use

```sql
select signature, definition from recovery_b370233.routines
where split_part(signature,'(',1) in ('list_customers','company_finance','clientes_resumo');
```

Prepare uma migração corretiva versionada para as funções afetadas e valide as permissões. Não substitua tabelas inteiras pela cópia. Corrija preços, datas ou vínculos somente nos registros afetados por operações auditadas. Preserve o histórico, os novos clientes e todos os vínculos posteriores legítimos. Valide as contagens e os totais antes de liberar as operações.

## Verificação

A soma das abas Ativos, Desativados e Em conferência deve ser igual à aba Todos. A aba Em conferência inclui cadastros habilitados sem chip ou AirTag ativos vinculados. A conferência com WHMCS e a migração de vínculos pertencem à Fase 2.
