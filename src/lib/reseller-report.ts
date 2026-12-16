import type { MonthlyReport } from "@/lib/reseller-report-types";
import { formatLocalDate } from "@/lib/chip-rules";
import { formatBRL } from "@/lib/reseller-calculator";

/**
 * Relatório mensal do revendedor (15/12/2026)
 *
 * É a "ordem de serviço" do mês fechado: o que foi cobrado, quantos veículos,
 * quantos chips por situação, o que foi cancelado e o detalhe linha por linha
 * com ICCID, IMEI e placa. O cliente confere e o financeiro cobra pelo mesmo
 * documento, então os dois saem do mesmo objeto — o do banco.
 */

const dataBR = (v: unknown) => {
  if (!v) return "";
  try {
    return formatLocalDate(String(v).slice(0, 10));
  } catch {
    return String(v);
  }
};

// CHIP_LABELS é plural ("Ativos") porque serve de aba na lista; no relatório
// a linha é uma só, então o singular é escrito aqui.
const SITUACAO: Record<string, string> = {
  aguardando_ativacao: "Aguardando ativação",
  ativo: "Ativo",
  em_cancelamento: "Em cancelamento",
  cancelado: "Cancelado",
  reativacao_solicitada: "Reativação solicitada",
  inativo: "Inativo",
  descartado: "Descartado",
};
const situacao = (s: string) => SITUACAO[s] ?? s ?? "";

const nomeArquivo = (r: MonthlyReport, ext: string) =>
  `Relatorio-${r.competencia}-${(r.revendedor.nome || "revendedor")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)}.${ext}`;

/** Linhas da aba principal, no formato planilha. */
function gradeRelatorio(r: MonthlyReport): (string | number)[][] {
  const os = r.ordem_servico;
  const g: (string | number)[][] = [];

  g.push(["CarBlock Rastreadores"]);
  g.push(["Relatório mensal de serviços"]);
  g.push([]);
  g.push(["Cliente", r.revendedor.nome]);
  if (r.revendedor.razao_social) g.push(["Razão social", r.revendedor.razao_social]);
  g.push(["CPF/CNPJ", r.revendedor.documento ?? ""]);
  if (r.revendedor.telefone) g.push(["Telefone", r.revendedor.telefone]);
  if (r.revendedor.email) g.push(["E-mail", r.revendedor.email]);
  g.push(["Competência", r.competencia]);
  g.push(["Período", `${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`]);
  g.push(["Emitido em", new Date(r.emissao.data).toLocaleString("pt-BR")]);
  g.push([]);

  // --- resumo de linhas
  const s = r.resumo_linhas;
  g.push(["SITUAÇÃO DAS LINHAS"]);
  g.push(["Total", s.total ?? 0]);
  g.push(["Ativas", s.ativas ?? 0]);
  g.push(["Aguardando ativação", s.aguardando ?? 0]);
  g.push(["Em cancelamento", s.em_cancelamento ?? 0]);
  g.push(["Canceladas", s.canceladas ?? 0]);
  g.push(["Pedido de reativação", s.reativacao ?? 0]);
  g.push(["Inativas", s.inativas ?? 0]);
  g.push(["Descartadas", s.descartadas ?? 0]);
  g.push([]);

  // --- ordem de serviço
  g.push(["ORDEM DE SERVIÇO"]);
  g.push(["Item", "Quantidade", "Valor unitário", "Total"]);
  const item = (titulo: string, qtd: number, unit: number, total: number) =>
    g.push([titulo, qtd, unit ? formatBRL(unit) : "", formatBRL(total)]);

  const veic = os.itens.find((i) => i.tipo === "veiculos");
  if (veic) {
    item("Veículos", veic.quantidade ?? 0, 0, veic.total_cents);
    for (const f of veic.faixas ?? []) {
      g.push([`   faixa ${f.faixa}`, f.quantidade, formatBRL(f.unit_cents), formatBRL(f.total_cents)]);
    }
    if (veic.minimo_aplicado) {
      g.push([
        `   mínimo aplicado`,
        "",
        "",
        formatBRL(veic.minimo_cents ?? 0),
      ]);
    }
  }
  for (const it of os.itens) {
    if (it.tipo === "veiculos") continue;
    if (it.tipo === "servicos") {
      for (const sv of it.itens ?? []) {
        g.push([
          `   ${sv.label}`,
          sv.quantity,
          formatBRL(sv.unit_cents),
          formatBRL(sv.total_cents),
        ]);
      }
      // sem item detalhado mas com valor: mostra uma linha só com o total
      if ((it.itens ?? []).length === 0) {
        g.push([
          "   Serviços e módulos",
          it.quantidade || "",
          "",
          formatBRL(it.total_cents),
        ]);
      }
      continue;
    }
    item(it.titulo, it.quantidade ?? 0, it.unit_cents ?? 0, it.total_cents);
    if (it.observacao) g.push([`   ${it.observacao}`, "", "", ""]);
  }
  g.push(["TOTAL DO MÊS", "", "", formatBRL(os.total_cents)]);
  g.push([]);

  // --- movimento de veículos
  if (r.movimento_veiculos.length) {
    g.push(["MOVIMENTO DE PLACAS NO MÊS"]);
    g.push(["Tipo", "Quantidade", "Motivo", "Observação", "Quando"]);
    for (const m of r.movimento_veiculos) {
      g.push([
        m.tipo,
        m.quantidade,
        m.motivo ?? "",
        m.observacao ?? "",
        new Date(m.quando).toLocaleDateString("pt-BR"),
      ]);
    }
    g.push([]);
  }

  // --- cancelamentos
  if (r.cancelamentos.length) {
    g.push(["CANCELAMENTOS DO MÊS"]);
    g.push(["ICCID", "Linha", "Placa", "Modelo", "Operadora", "Tipo", "Quando", "Taxa"]);
    for (const c of r.cancelamentos) {
      g.push([
        c.iccid,
        c.msisdn ?? "",
        c.placa ?? "",
        c.modelo ?? "",
        c.operadora ?? "",
        c.tipo,
        new Date(c.quando).toLocaleDateString("pt-BR"),
        formatBRL(c.taxa_cents),
      ]);
    }
    g.push([]);
  }

  // --- detalhe das linhas
  g.push(["LINHAS VINCULADAS"]);
  g.push(["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação", "Custo", "Venda"]);
  for (const l of r.linhas) {
    g.push([
      l.iccid,
      l.msisdn ?? "",
      l.imei ?? "",
      l.placa ?? "",
      l.modelo ?? "",
      l.operadora ?? "",
      situacao(l.situacao),
      l.custo_cents ? formatBRL(l.custo_cents) : "",
      l.venda_cents ? formatBRL(l.venda_cents) : "",
    ]);
  }

  return g;
}

/** Planilha (.xlsx) com o relatório e uma aba só das linhas. */
export async function gerarRelatorioXlsx(r: MonthlyReport): Promise<Blob> {
  const X = await import("@e965/xlsx");
  const wb = X.utils.book_new();

  const grade = gradeRelatorio(r);
  const ws = X.utils.aoa_to_sheet(grade);
  // tudo como texto: ICCID e IMEI não podem virar número (perdem dígito)
  for (const [addr, cell] of Object.entries(ws)) {
    if (addr.startsWith("!")) continue;
    if (cell && typeof cell === "object") {
      cell.t = "s";
      delete (cell as { f?: unknown }).f;
      cell.z = "@";
    }
  }
  ws["!cols"] = [{ wch: 34 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 }, { wch: 20 }, { wch: 14 }, { wch: 14 }];
  X.utils.book_append_sheet(wb, ws, "Relatório");

  // aba só das linhas, para quem quiser filtrar
  const cab = ["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação", "Custo", "Venda"];
  const corpo = r.linhas.map((l) => [
    l.iccid,
    l.msisdn ?? "",
    l.imei ?? "",
    l.placa ?? "",
    l.modelo ?? "",
    l.operadora ?? "",
    situacao(l.situacao),
    l.custo_cents ? formatBRL(l.custo_cents) : "",
    l.venda_cents ? formatBRL(l.venda_cents) : "",
  ]);
  const ws2 = X.utils.aoa_to_sheet([cab, ...corpo]);
  for (const [addr, cell] of Object.entries(ws2)) {
    if (addr.startsWith("!")) continue;
    if (cell && typeof cell === "object") {
      cell.t = "s";
      delete (cell as { f?: unknown }).f;
      cell.z = "@";
    }
  }
  ws2["!cols"] = cab.map(() => ({ wch: 22 }));
  X.utils.book_append_sheet(wb, ws2, "Linhas");

  const bytes: Uint8Array = X.write(wb, { type: "array", bookType: "xlsx" });
  return new Blob([new Uint8Array(bytes)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** PDF com o mesmo conteúdo, paginado. */
export async function gerarRelatorioPdf(r: MonthlyReport): Promise<Blob> {
  const D = await import("docx");
  const os = r.ordem_servico;
  const s = r.resumo_linhas;

  const txt = (t: string, opt: { bold?: boolean; size?: number } = {}) =>
    new D.Paragraph({
      children: [new D.TextRun({ text: t, size: opt.size ?? 20, ...(opt.bold ? { bold: true } : {}) })],
      spacing: { after: 60 },
    });

  const tabela = (cab: string[], linhas: string[][], larguras?: number[]) =>
    new D.Table({
      width: { size: 9026, type: D.WidthType.DXA },
      ...(larguras ? { columnWidths: larguras } : {}),
      rows: [
        new D.TableRow({
          children: cab.map(
            (c) =>
              new D.TableCell({
                shading: { fill: "1E3A5F" },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [
                  new D.Paragraph({
                    children: [new D.TextRun({ text: c, bold: true, color: "FFFFFF", size: 18 })],
                  }),
                ],
              }),
          ),
        }),
        ...linhas.map(
          (lin) =>
            new D.TableRow({
              children: lin.map(
                (c) =>
                  new D.TableCell({
                    margins: { top: 50, bottom: 50, left: 100, right: 100 },
                    children: [new D.Paragraph({ children: [new D.TextRun({ text: c, size: 17 })] })],
                  }),
              ),
            }),
        ),
      ],
    });

  const blocos: (typeof D.Paragraph.prototype | typeof D.Table.prototype)[] = [];

  blocos.push(txt("CarBlock Rastreadores", { bold: true, size: 32 }));
  blocos.push(txt("Relatório mensal de serviços", { size: 24 }));
  blocos.push(txt(""));
  blocos.push(txt(`Cliente: ${r.revendedor.nome}`, { bold: true }));
  if (r.revendedor.razao_social) blocos.push(txt(`Razão social: ${r.revendedor.razao_social}`));
  if (r.revendedor.documento) blocos.push(txt(`CPF/CNPJ: ${r.revendedor.documento}`));
  if (r.revendedor.email) blocos.push(txt(`E-mail: ${r.revendedor.email}`));
  blocos.push(
    txt(`Competência: ${r.competencia} — ${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`),
  );
  blocos.push(txt(`Emitido em ${new Date(r.emissao.data).toLocaleString("pt-BR")}`));
  blocos.push(txt(""));

  // situação das linhas
  blocos.push(txt("Situação das linhas", { bold: true, size: 22 }));
  blocos.push(
    tabela(
      ["Total", "Ativas", "Aguardando", "Cancelamento", "Canceladas", "Reativação", "Inativas"],
      [
        [
          String(s.total ?? 0),
          String(s.ativas ?? 0),
          String(s.aguardando ?? 0),
          String(s.em_cancelamento ?? 0),
          String(s.canceladas ?? 0),
          String(s.reativacao ?? 0),
          String(s.inativas ?? 0),
        ],
      ],
    ),
  );
  blocos.push(txt(""));

  // ordem de serviço
  blocos.push(txt("Ordem de serviço do mês", { bold: true, size: 22 }));
  const linhasOs: string[][] = [];
  for (const it of os.itens) {
    if (it.tipo === "servicos") {
      for (const sv of it.itens ?? []) {
        linhasOs.push([sv.label, String(sv.quantity), formatBRL(sv.unit_cents), formatBRL(sv.total_cents)]);
      }
      if ((it.itens ?? []).length === 0) linhasOs.push([it.titulo, "0", "", formatBRL(0)]);
      continue;
    }
    linhasOs.push([
      it.titulo,
      String(it.quantidade ?? 0),
      it.unit_cents ? formatBRL(it.unit_cents) : "",
      formatBRL(it.total_cents),
    ]);
    const veic = it.tipo === "veiculos" ? it : null;
    if (veic?.faixas?.length) {
      for (const f of veic.faixas) {
        linhasOs.push([`  faixa ${f.faixa}`, String(f.quantidade), formatBRL(f.unit_cents), formatBRL(f.total_cents)]);
      }
    }
  }
  linhasOs.push(["TOTAL DO MÊS", "", "", formatBRL(os.total_cents)]);
  blocos.push(tabela(["Item", "Qtd", "Unitário", "Total"], linhasOs, [4200, 1000, 1800, 2026]));
  blocos.push(txt(""));

  // cancelamentos
  if (r.cancelamentos.length) {
    blocos.push(txt("Cancelamentos do mês", { bold: true, size: 22 }));
    blocos.push(
      tabela(
        ["ICCID", "Placa", "Operadora", "Tipo", "Quando"],
        r.cancelamentos.map((c) => [
          c.iccid,
          c.placa ?? c.modelo ?? "",
          c.operadora ?? "",
          c.tipo,
          new Date(c.quando).toLocaleDateString("pt-BR"),
        ]),
        [2600, 1400, 2200, 1600, 1226],
      ),
    );
    blocos.push(txt(""));
  }

  // detalhe das linhas
  blocos.push(txt("Linhas vinculadas", { bold: true, size: 22 }));
  blocos.push(
    tabela(
      ["ICCID", "Linha", "IMEI", "Placa", "Operadora", "Situação"],
      r.linhas.map((l) => [
        l.iccid,
        l.msisdn ?? "",
        l.imei ?? "",
        l.placa ?? l.modelo ?? "",
        l.operadora ?? "",
        situacao(l.situacao),
      ]),
      [2400, 1300, 1900, 1200, 1400, 826],
    ),
  );

  const doc = new D.Document({
    styles: { default: { document: { run: { font: "Arial", size: 20 } } } },
    sections: [
      {
        properties: {
          page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } },
        },
        children: blocos,
      },
    ],
  });
  return D.Packer.toBlob(doc);
}

export function nomeDoArquivo(r: MonthlyReport, ext: string): string {
  return nomeArquivo(r, ext);
}
