# Correção de IMEIs repetidos — 25/12/2026

Autorização do proprietário: preservar IMEI da linha vinculada a cliente ativo e limpar IMEIs duplicados possivelmente informados durante testes com o mesmo rastreador. Não apagar chips nem interferir em ICCIDs, vínculos, status, preços ou cancelamentos.

## Levantamento antes da correção
- 3.444 chips; 55 grupos de IMEI repetido; 62 valores adicionais repetidos, em 117 registros.
- 1 grupo com vínculo de cliente; 3 grupos com um vínculo de revendedor; 1 grupo com dois vínculos de revendedor.
- 50 grupos sem vínculos. Os 55 grupos representam possíveis testes, não confirmações técnicas de qual aparelho é o correto.
- 1 registro duplicado já descartado e não editável.
- Plano de limpeza: 60 IMEIs **somente** nos registros não vinculados, não descartados e fora do registro principal.
- Critério para preservar registro principal dentro do grupo: vínculo de cliente; vínculo de revendedor; status ativo; última conexão; data de ativação; atualização; ID para desempate determinístico.
- O registro mantido nos 50 grupos sem vínculo é **provisório**, não comprovação de qual linha possui fisicamente o equipamento. Confiar no cadastro/operadora para validá-lo.
- Dois IMEIs repetidos permanecem por proteção: um grupo tem dois vínculos de revendedor e outro inclui chip descartado.

## Recuperação
- GitHub: `backup/imei-duplicados-antes-limpeza-20261225` e `docs/rollback_imei_duplicados_20261225.sql`.
- Cópia integral, anterior à alteração, de todas as 117 linhas afetadas pela análise: tabela privada `carblock_maintenance.imei_cleanup_20261225` com dados originais, IMEI anterior, revisão, vínculos e seleção.
- O script de reversão confere que cada chip ainda está sem IMEI, com revisão exatamente uma acima e vínculos/status iguais, antes de restaurar. Não executar após novas edições sem revisão manual.
- A cópia das linhas e o backup no GitHub **não substituem** backup físico/PITR do PostgreSQL; verificação desse recurso ainda pendente.

## Auditoria, sincronização e operação
- A alteração pelo Supabase usa os triggers existentes `chips_validate` e `chips_audit`, preservando histórico e revisão; cria ainda entradas de auditoria específicas indicando manutenção autorizada.
- O sistema já possui `chips` no Realtime, e a atualização das linhas aciona a invalidação de indicadores nas sessões conectadas.
- A migração é transacional e bloqueia se os dados mudarem ou a contagem prevista divergir.
- Nenhum cliente foi notificado e nenhum chip foi ativado/cancelado/desvinculado.
- O IMEI permanecerá vazio nas linhas corrigidas até o cadastro do número correto pela equipe.
- Não criar unicidade global de IMEI até revisar os dois grupos protegidos e a hipótese de equipamentos multichip.
