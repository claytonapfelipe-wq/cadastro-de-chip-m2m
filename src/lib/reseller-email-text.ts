/** Texto do e-mail que o cliente recebe. Simples, sem depender de HTML. */
export function corpoDoEmail(opts: {
  nome: string;
  competencia: string;
  periodo: { de: string; ate: string };
  linhas: number;
  ativas: number;
  aguardando: number;
  canceladas: number;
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
    `- Linhas ativas: ${opts.ativas}`,
    `- Aguardando ativação: ${opts.aguardando}`,
    `- Linhas canceladas no mês: ${opts.canceladas}`,
    `- Total do mês: ${brl(opts.totalCents)}`,
    "",
    "O arquivo em anexo traz a ordem de serviço completa, com veículos, chips por " +
      "situação, cancelamentos, serviços contratados e o detalhe de cada linha " +
      "(ICCID, IMEI e placa).",
    "",
    "Qualquer divergência, responda este e-mail que conferimos junto.",
    "",
    "CarBlock Rastreadores",
    `Financeiro — ${opts.emailContato}`,
  ].join("\n");
}
