/** Texto do e-mail que o cliente recebe. Simples, sem depender de HTML. */
export function corpoDoEmail(opts: {
  nome: string;
  competencia: string;
  periodo: { de: string; ate: string };
  linhas: number;
  ativas: number;
  aguardando: number;
  canceladas: number;
  /** Quantos chips entram na cobrança (todo vinculado, menos cancelado/descartado). */
  chipsCobrados?: number | undefined;
  totalCents: number;
  emailContato: string;
}): string {
  const dataBR = (iso: string) => {
    const [a, m, d] = iso.slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  };
  const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  return [
    `Olá, ${opts.nome}.`,
    "",
    `Segue o relatório de serviços da CarBlock referente a ${opts.competencia} ` +
      `(${dataBR(opts.periodo.de)} a ${dataBR(opts.periodo.ate)}).`,
    "",
    "Resumo do mês:",
    `- Linhas vinculadas: ${opts.linhas}`,
    ...(opts.chipsCobrados !== undefined
      ? [`- Chips cobrados: ${opts.chipsCobrados} (todos os vinculados, inclusive os que aguardam ativação)`]
      : []),
    `- Linhas ativas: ${opts.ativas}`,
    `- Aguardando ativação: ${opts.aguardando}`,
    `- Linhas canceladas no mês: ${opts.canceladas}`,
    `- Total do mês: ${brl(opts.totalCents)}`,
    "",
    "Vão dois anexos:",
    "- Fechamento do mês: uma página, com o resumo do que foi cobrado.",
    "- Relatório completo: a ordem de serviço com veículos, chips por situação, " +
      "cancelamentos, serviços contratados e o detalhe de cada linha (ICCID, IMEI e placa).",
    "",
    "Qualquer divergência, responda este e-mail que conferimos junto.",
    "",
    "CarBlock Rastreadores",
    `Financeiro — ${opts.emailContato}`,
  ].join("\n");
}
