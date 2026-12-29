# Revendedores — primeira etapa
Aprovado: um único item Revendedores no menu, dashboard próprio, abas internas Dados, Quantidades, Preços, Chips, Módulos, Faturamento e Histórico. Não cadastrar veículos individuais.
O estoque M2M é único. Cliente final e revendedor são referências independentes e opcionais. Transferência e desvínculo independem da situação operacional; não apagar histórico.
Motor inicial em src/lib/reseller-rules.ts: valores em centavos, cinco modalidades, mínimo exclusivo dos veículos, chips faturáveis vinculados ou quantidade manual, serviços adicionais e desconto. Faixa sobreposta corrigida para 501–800. Contrato base + excedentes é padrão. Preço padrão não altera contratos antigos. Cobrança integral inicialmente; proporcionalidade futura configurável.
Próxima entrega: persistência com RLS, vínculo de chips, edição de faixas, movimentações e vigência, dashboard e abas internas; fechamento mensal com snapshot, auditoria e sincronização. O motor não emite cobranças nem altera produção. A integração e os testes de banco são pendentes.

## Ponto de retomada após 283b316

A reorganização de Revendedores foi aprovada como prioridade antes do Financeiro geral. Foram revisados os prints e o código. A primeira revisão de navegação e conferência foi implementada. O texto da primeira etapa acima é histórico. Já existem funções de faturamento, PDF, Excel e e-mail.

### Clientes e Chips

A revisão sequencial, os atalhos de pendências e os ajustes para celulares estão na main. Passaram 582 testes. A conferência visual usou dados simulados. A publicação e a verificação autenticada em produção continuam pendentes.

Na última auditoria em leitura, 844 dos 854 documentos da planilha correspondiam a clientes ativos. Havia mais um inativo fora da planilha. Manter as 10 fichas pendentes para correção manual e preservar os vínculos. Há também 134 endereços incompletos e dois IMEIs repetidos a revisar. Não versionar planilhas pessoais.

### Próximo passo e plano de trabalho

1. Auditar os cálculos por revendedor e competência. Conferir o mínimo contratual, taxas e divergências entre previsão, fatura e relatório. Corrigir a troca de mês ignorada na ficha e impedir que custos internos apareçam nos documentos do revendedor.
2. Unificar a lista com busca, competência e filtros de situação. Abrir a ficha em Resumo e fechamento. Separar as demais abas em Veículos, Chips, Serviços, Histórico e Cadastro e preços.
3. Mostrar saldo anterior, entradas, saídas e contagem final por quantidade. Buscar chips sob demanda. Integrar cancelamentos e reativações e distinguir serviços recorrentes, avulsos e parcelados.
4. Conferir quantidades, preços e pendências antes de confirmar um único fechamento por revendedor e mês. Preservar linhas, preços e movimentos do período para reemissão histórica. Auditar correções.
5. Gerar o Demonstrativo Mensal de Serviços em PDF resumido, PDF detalhado e Excel com resumo, veículos, chips, cancelamentos, reativações e serviços. Conferir totais contra o fechamento. Manter a ordem de serviço separada.
6. Integrar ao contas a receber sem duplicar cobranças. Separar pagamentos, juros e carnês do fluxo principal. Testar em computador e celular. Preservar contratos, vínculos, faturas e históricos. Publicar somente com autorização.

### Cinco decisões comerciais a confirmar antes de alterar cálculos

- Veículos — saldo final integral, proporcional diário ou quantidade na data de contagem?
- Ativação de chip — mês integral, proporcional ou próximo fechamento?
- Cancelamento e reativação — quais taxas, se variam por contrato e se há mensalidade no mês do cancelamento?
- Mensalidade mínima — vale também para zero veículos?
- Calendário — manter contagem de 8 a 15 e vencimento em 25 ou configurar por revendedor?

Os valores dos exemplos não definem regras gerais. Continuar pelo GitHub sem usar créditos do Lovable.

### Ponto de retomada após a primeira revisão

- A competência permanece selecionada entre lista, ficha e financeiro durante a navegação no módulo. A previsão geral aparece no mês corrente. Para meses anteriores use as faturas registradas.
- A ficha separa resumo, veículos, chips, serviços, histórico e cadastro. A previsão na ficha usa o contrato e os chips atuais. O fechamento existente pode incluir taxas e contagem salva. Os movimentos exibem até 100 registros do mês selecionado.
- A planilha externa omite custo e venda internos nas duas abas. O demonstrativo compara mês e total com a fatura antes de liberar os botões. A comparação não garante que cada linha histórica seja a mesma.
- Na consulta de dezembro de 2026, 13 dos 14 revendedores ativos tinham zero veículos com mínimo positivo. Não houve alteração contratual. Confirmar a regra de mínimo antes de gerar faturas em lote.
- Próxima etapa técnica prevista para cancelamentos e reativações por competência, revisão de serviços avulsos e preservação dos itens históricos no fechamento. Manter as decisões comerciais acima em aberto.

## Etapa 3 — Conferência do mês

- O fechamento individual compara a fatura, a contagem salva ou a previsão (nessa ordem) com o demonstrativo. A tela consulta novamente antes de fechar e impede a confirmação em caso de divergência ou erro. A verificação não é atômica com a gravação e não altera a emissão em lote.
- O histórico separa solicitações e conclusões do mês. Pendências refletem o estado atual. Parcelas por vencimento e cobranças avulsas aparecem separadamente.
- Continuam pendentes a escolha entre pedido e conclusão para a taxa de cancelamento e a decisão sobre repasse da reativação. A próxima etapa é preservar os itens históricos do fechamento.

## Repasse de taxas a partir da migração 20261229100000

- Cada cancelamento ou reativação concluído registra a taxa da linha para o revendedor da operação. A competência começa no mês do registro em São Paulo e avança enquanto existir fatura emitida, mesmo sem pagamento. Solicitações, substituições e primeira ativação não geram esses repasses.
- A contagem automática ainda sem fatura atualiza chips e taxas no fechamento. Os valores de veículos e serviços salvos são mantidos. A prévia contratual continua sem taxas. A conferência e a ordem de serviço discriminam os repasses.
- Sem recomposição retroativa. Nenhuma fatura anterior é refeita. O vínculo de uma linha nova aguardando ativação usa o dia do vínculo para cliente ou revendedor, sem comando à operadora.

## Arquivo dos fechamentos

Na emissão individual e em lote, a fatura e o demonstrativo são gravados na mesma transação. Divergências de quantidades ou subtotais impedem a emissão. A consulta autenticada reutiliza a cópia gravada, com vencimento e dados do momento da emissão. A conferência de movimentos continua operacional.

Faturas anteriores à migração 20261229110000 preservam os totais originais. Seus detalhes usam dados atuais identificados como reconstruídos. Não usar esses detalhes para comprovar vínculos históricos. A definição de novos preços por revendedor continua pendente.

## Painel financeiro

Em Revendedores → Financeiro, a previsão considera apenas contratos ativos sem fatura emitida. Faturas e avulsas seguem a competência, carnês seguem o vencimento da parcela. Recebido corresponde às baixas desses títulos. Atrasos são calculados pelo saldo individual no calendário de São Paulo.

Margem das linhas considera apenas o repasse dos chips faturáveis menos seus custos cadastrados. Usa dados do fechamento quando disponíveis. Faturas antigas sem arquivo, linhas sem custo positivo e divergências de quantidade não geram margem estimada. Nenhum preço é redefinido.

## Chips na ficha do revendedor

- Busca dos vinculados por linha, ICCID, IMEI, placa e modelo. O ICCID abre o histórico. Os atalhos para cancelamentos e reativações passam o ICCID para a busca da tela responsável.
- Transferência direta de linha ativa entre revendedores, com validação de vínculo, revisão e preço atual do destino. Repasse zero recebe aviso e pode ser confirmado. O contrato do destino determina o próximo fechamento.
- Vínculo em lote disponível para linhas ativas e novas aguardando ativação. Desvincular mantém a situação da linha. Cancelamentos e reativações em andamento impedem o desvínculo na ficha.

## Movimentação de veículos

A ficha compara o saldo com a quantidade faturada no mês anterior. Sem fatura anterior, usa o saldo inicial calculado. Divergências na abertura são sinalizadas para conferência. O campo de quantidade aceita de 1 a 10.000 veículos por operação.

A confirmação compara o saldo revisado com o saldo atual sob bloqueio do revendedor. Movimentações que afetariam meses faturados ou deixariam um saldo mensal futuro negativo são recusadas. Em meses posteriores ainda abertos, contagens automáticas existentes são ajustadas apenas no componente de veículos com os preços já salvos. Contagens manuais sem dados de cálculo exigem revisão. O histórico exibe os 100 registros mais recentes com data e hora de São Paulo.

## Serviços dos revendedores

A aba Serviços reúne recorrentes, avulsos, parcelamentos e ordens de serviço. Histórico e pagamentos mantém consultas e baixas. Apenas os recorrentes compõem a fatura mensal. Ao salvar o contrato, o subtotal de serviços é atualizado nas contagens automáticas sem fatura.

A conferência compara revendedor, competência, descrição normalizada e valor total. Carnês usam o mês do primeiro vencimento e o total do pedido. Para distinguir serviços do mesmo valor, informe placa ou OS na descrição. Textos ou valores diferentes podem escapar da comparação. Faturas antigas sem itens arquivados não permitem a mesma conferência.

## Auditoria do fechamento em lote

Na simulação de dezembro de 2026, repetir o fechamento preservava as faturas, mas as contava novamente como novas. Erros de validação apareciam como pagamentos. O lote agora compara o valor revisado para cada revendedor, soma apenas as novas emissões e lista separadamente faturas preservadas e pendências de validação. Uma previsão desatualizada reverte o lote. Uma pendência de validação individual permite concluir os demais fechamentos. A baixa integral exige confirmação também na lista geral.

Na conferência da base havia 14 revendedores ativos. A fatura de R$ 2.747,60 e a previsão de R$ 2.750,00 para os demais somavam R$ 5.497,60. Treze contratos com zero veículos tinham mínimo positivo. Conferir os mínimos antes de emitir. Não houve mudança de contrato. A fatura original anterior ao arquivo continua sem garantia de reconstrução dos detalhes históricos.

Para repetir as verificações transacionais, executar separadamente os testes SQL reseller_archive, reseller_batch, reseller_fee_events, reseller_movements, reseller_services e reseller_transfer em ambiente de teste com os dados necessários. Todos terminam com rollback. A validação dos PDFs cobre geração e paginação. A revisão visual em celular e computador continua pendente.
