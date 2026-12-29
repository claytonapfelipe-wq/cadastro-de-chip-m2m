# Financeiro consolidado

No Dashboard, o atalho Financeiro abre a projeção administrativa do mês atual e dos 11 seguintes. A consulta é somente leitura, verifica o administrador ativo e não gera cobranças.

- Clientes ativos com linhas ativas e AirTags ativas entram pelo valor integral nos meses de vencimento. Linhas antigas sem plano usam a venda mensal. Um IMEI identifica o rastreador e não acrescenta uma segunda receita.
- Revendedores entram pela fatura não cancelada ou pela projeção quando ainda não emitida. Avulsos seguem a competência e parcelas seguem o vencimento. Baixas são parte do total registrado e aparecem para conferência.
- Os custos incluem a carteira atual de linhas ativas, inclusive as sem titular. Taxas seguem o histórico de operações efetivadas, sem novas ativações ou substituições. Pedidos pendentes aparecem separadamente.
- A margem é o saldo dividido pela receita prevista. Fica indisponível com receita zero. A projeção parcial não determina lucro líquido. Custos de aquisição, tributos e despesas administrativas ficam fora do cálculo.

O teste SQL company_finance.sql verifica a restrição de acesso e compara 12 meses com séries de vencimentos calculadas independentemente.
