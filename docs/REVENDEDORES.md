# Revendedores — primeira etapa
Aprovado: um único item Revendedores no menu, dashboard próprio, abas internas Dados, Quantidades, Preços, Chips, Módulos, Faturamento e Histórico. Não cadastrar veículos individuais.
O estoque M2M é único. Cliente final e revendedor são referências independentes e opcionais. Transferência e desvínculo independem da situação operacional; não apagar histórico.
Motor inicial em src/lib/reseller-rules.ts: valores em centavos, cinco modalidades, mínimo exclusivo dos veículos, chips faturáveis vinculados ou quantidade manual, serviços adicionais e desconto. Faixa sobreposta corrigida para 501–800. Contrato base + excedentes é padrão. Preço padrão não altera contratos antigos. Cobrança integral inicialmente; proporcionalidade futura configurável.
Próxima entrega: persistência com RLS, vínculo de chips, edição de faixas, movimentações e vigência, dashboard e abas internas; fechamento mensal com snapshot, auditoria e sincronização. O motor não emite cobranças nem altera produção. A integração e os testes de banco são pendentes.

## Ponto de retomada após 283b316

A reorganização de Revendedores foi aprovada como prioridade antes do Financeiro geral. Foram revisados os prints e o código. A implementação desta reorganização ainda não começou. O texto da primeira etapa acima é histórico. Já existem funções de faturamento, PDF, Excel e e-mail.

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

Os valores dos exemplos não definem regras gerais. Retomar pela etapa 1 via GitHub, sem usar créditos do Lovable.
