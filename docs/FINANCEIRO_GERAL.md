# Financeiro consolidado

No Dashboard, o atalho Financeiro abre a projeção administrativa do mês atual e dos 11 seguintes. A consulta é somente leitura, verifica o administrador ativo e não gera cobranças.

- Clientes ativos com linhas ativas e AirTags ativas entram pelo valor integral nos meses de vencimento. Linhas antigas sem plano usam a venda mensal. Um IMEI identifica o rastreador e não acrescenta uma segunda receita.
- Revendedores entram pela fatura não cancelada ou pela projeção quando ainda não emitida. Avulsos seguem a competência e parcelas seguem o vencimento. Baixas são parte do total registrado e aparecem para conferência.
- Os custos incluem a carteira atual de linhas ativas, inclusive as sem titular. Taxas seguem o histórico de operações efetivadas, sem novas ativações ou substituições. Pedidos pendentes aparecem separadamente.
- A margem é o saldo dividido pela receita prevista. Fica indisponível com receita zero. A projeção parcial não determina lucro líquido. Custos de aquisição, tributos e despesas administrativas ficam fora do cálculo.

O teste SQL company_finance.sql verifica a restrição de acesso e compara 12 meses com séries de vencimentos calculadas independentemente.

## Central de pendências financeiras

No Dashboard administrativo, logo abaixo do consolidado, as listas usam somente linhas ativas. A consulta separa custo ausente ou zerado, mensalidade de cliente ausente ou zerada, linhas sem titular com e sem IMEI e linhas vinculadas sem IMEI. A mesma linha pode ter pendências diferentes. Um chip sem titular pode estar em estoque. Confirme o destino antes de vincular.

Os contadores e as listas usam os mesmos filtros no servidor. A busca aceita número, ICCID, IMEI e placa. A correção abre o cadastro existente e atualiza os indicadores após salvar. Para revendedores, consulte o repasse na ficha do parceiro.

### Conferência de linhas ativas sem titular

Cada linha ativa sem cliente e sem revendedor entra uma vez na conferência. A última conexão registrada separa os últimos 30 dias das conexões mais antigas. Quando a data falta, o painel separa as linhas com placa ou IMEI das que exigem conferência pelo ICCID. As listas priorizam os maiores custos. A soma considera apenas custos positivos cadastrados. A triagem não comprova uso, localização ou economia e não executa cancelamentos.

### Classificação operacional

O administrador abre uma lista de linhas ativas sem titular, escolhe o destino e salva. Pode voltar a Sem classificação. Em estoque e Uso interno identificam destinos conhecidos. Aguardando identificação e Candidata a cancelamento exigem acompanhamento. Nenhuma categoria altera os cálculos ou solicita cancelamento. Os grupos operacionais e os de conexão apresentam a mesma carteira sob dois critérios.

O histórico do chip registra a edição e o autor. Vincular a cliente ou revendedor ou sair do estado ativo limpa a classificação atual. Se voltar a ficar livre, a linha exige nova conferência.

### Lotes, economia e relatórios

Na lista de linhas, o administrador pode abrir Classificar em lote. A seleção abrange as linhas ativas livres da página, até 15. A revisão mostra apenas destinos que vão mudar. Trocas de busca, página ou revisão reiniciam a seleção. A operação ordena os IDs, verifica as revisões e grava o lote em uma única transação. Conflitos impedem a gravação de todo o lote.

O consolidado soma os custos positivos das candidatas a cancelamento ainda ativas e livres. O potencial de 12 meses multiplica o mensal por 12, sem taxas de saída e com preços constantes. A previsão mantém o custo atual. A última conexão e a ausência de titular sozinhas não determinam economia.

Baixar PDF e Baixar Excel usam os mesmos dados da competência exibida. A carteira representa a posição atual. Os recebimentos dos revendedores e o custo de linhas livres já integram os totais. A planilha armazena valores numéricos em reais.
