import { consolidate, companyFinanceSchema } from "./company-finance";
import { formatDateTimeBR } from "./datetime";
import { formatMoney } from "./money";
type Data = ReturnType<typeof companyFinanceSchema.parse>;
type Section = [string, [string, number][], boolean];
export function reportSections(d: Data): Section[] {
  const t = consolidate(d);
  return [
    [
      "Resultado",
      [
        ["Receita prevista", t.revenue],
        ["Custos conhecidos", t.expenses],
        [t.incomplete ? "Saldo parcial" : "Saldo previsto", t.balance],
      ],
      true,
    ],
    [
      "Receitas",
      [
        ["Clientes · planos de rastreamento", d.chipRevenue],
        ["AirTags", d.tagRevenue],
        ["Revendedores · a emitir", d.forecast],
        ["Faturas emitidas", d.issued],
        ["Avulsos", d.manual],
        ["Parcelas do mês", d.installments],
      ],
      true,
    ],
    [
      "Custos",
      [
        ["Linhas ativas", d.cost],
        ["Linhas em cancelamento", d.pendingCost ?? 0],
        ["Cancelamentos efetivados", d.cancel],
        ["Reativações efetivadas", d.resume],
      ],
      true,
    ],
    [
      "Revendedores · valores já incluídos nas receitas",
      [
        ["Recebido", d.received],
        ["A receber", t.registered - d.received],
      ],
      true,
    ],
    [
      "Carteira atual · quantidades",
      [
        ["Clientes com plano", d.customers],
        ["Linhas ativas", d.active],
        ["AirTags ativas", d.tags],
        ["Linhas sem titular", d.free],
        ["Candidatas a cancelamento", d.candidates],
        ["Candidatas sem custo informado ou positivo", d.unknownSavings],
        ["Linhas sem custo positivo", d.missingCost],
        ["Planos sem preço", d.missingPrice],
        ["Eventos sem taxa registrada", d.missingFees],
      ],
      false,
    ],
    [
      "Cenário de revisão · fora do cálculo do saldo",
      [
        ["Custo mensal sem titular já incluído nas despesas", d.freeCost],
        ["Economia bruta mensal potencial", d.savings],
        ["Potencial em 12 meses a preços constantes", d.savings * 12],
      ],
      true,
    ],
  ];
}
const notes = [
  "Projeção da carteira atual. Exclui impostos, despesas administrativas e aquisição de equipamentos.",
  "Economia condicionada ao cancelamento das candidatas. Exclui taxas de saída e custos desconhecidos.",
];
export async function financeFile(d: Data, month: string, ext: "pdf" | "xlsx") {
  const stamp = formatDateTimeBR(new Date());
  const title = "CarBlock   /   Financeiro consolidado";
  const subtitle =
    "Competência " +
    month.split("-").reverse().join("/") +
    "     ·     Emitido em " +
    stamp +
    " (Brasília)";
  const sections = reportSections(d);
  if (ext === "xlsx") {
    const X = await import("@e965/xlsx");
    const book = X.utils.book_new();
    const sheet = X.utils.aoa_to_sheet([[title], [subtitle], []]);
    let row = 3;
    const merged: number[] = [0, 1];
    for (const [label, items, money] of sections) {
      X.utils.sheet_add_aoa(
        sheet,
        [
          [label, money ? "Valor (R$)" : "Quantidade"],
          ...items.map(([k, v]) => [k, money ? v / 100 : v]),
        ],
        { origin: { r: row, c: 0 } },
      );
      row++;
      for (const _ of items) {
        row++;
        if (money) sheet["B" + row].z = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
      }
      row++;
    }
    for (const note of notes) {
      merged.push(row);
      X.utils.sheet_add_aoa(sheet, [[note]], { origin: { r: row++, c: 0 } });
    }
    sheet["!merges"] = merged.map((r) => ({ s: { r, c: 0 }, e: { r, c: 1 } }));
    sheet["!cols"] = [{ wch: 78 }, { wch: 30 }];
    X.utils.book_append_sheet(book, sheet, "Consolidado");
    return new Blob([X.write(book, { type: "array", bookType: "xlsx", compression: true })], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(title + " " + month);
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  const ink = rgb(0.09, 0.1, 0.24),
    green = rgb(0, 0.4, 0.29),
    white = rgb(1, 1, 1);
  page.drawRectangle({ x: 0, y: 762, width: 595, height: 80, color: ink });
  page.drawText(title, { x: 32, y: 802, font: bold, size: 18, color: white });
  page.drawText(subtitle, { x: 32, y: 779, font: regular, size: 10, color: white });
  let y = 741;
  for (const [label, items, money] of sections) {
    page.drawRectangle({ x: 26, y: y - 5, width: 543, height: 18, color: rgb(0.91, 0.96, 0.95) });
    page.drawText(label, { x: 32, y, font: bold, size: 10, color: green });
    y -= 18;
    for (const [k, v] of items) {
      const value = money ? formatMoney(v).replace(/\s/g, " ") : v.toLocaleString("pt-BR");
      page.drawText(k, { x: 32, y, font: regular, size: 10, color: ink });
      page.drawText(value, {
        x: 562 - bold.widthOfTextAtSize(value, 10),
        y,
        font: bold,
        size: 10,
        color: ink,
      });
      y -= 16;
    }
    y -= 7;
  }
  notes.forEach((n, i) =>
    page.drawText(n, { x: 32, y: 50 - i * 14, font: regular, size: 9, color: ink }),
  );
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
