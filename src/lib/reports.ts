import { z } from "zod";
import { analyzeMargins, type ActiveLine } from "./margins";
import { normalizeText } from "./quality";
export const titles = {
  clientes: "Rentabilidade por cliente",
  fornecedores: "Rentabilidade por fornecedor",
  operadoras: "Rentabilidade por operadora",
  situacao: "Ativas, ociosas e canceladas",
  perdas: "Linhas com prejuízo",
  pendencias: "Pendências financeiras por linha",
  custos: "Custos por fornecedor e operadora",
  ociosas: "Linhas ociosas",
  eventos: "Cancelamentos e reativações",
  qualidade: "Inconsistências cadastrais",
};
export type Kind = keyof typeof titles;
export const reportFilter = z
  .object({
    kind: z.enum(Object.keys(titles) as [Kind, ...Kind[]]),
    q: z.string().trim().max(100),
    from: z.union([z.string().date(), z.literal("")]),
    to: z.union([z.string().date(), z.literal("")]),
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, "Confira o período informado.");
export type Filter = z.infer<typeof reportFilter>;
export type Cell = string | number | null;
export type Table = {
  lineIds?: string[];
  headers: string[];
  rows: Cell[][];
  total: Cell[];
  note: string;
};
export function table(filter: Filter, headers: string[], data: Cell[][], note: string): Table {
  const key = normalizeText(filter.q);
  const matches = key
    ? data.filter((row) => row.some((v) => typeof v === "string" && normalizeText(v).includes(key)))
    : data;
  // Ao pesquisar um membro, mantenha o restante do grupo para comparação.
  const groups = new Set(matches.map((row) => row[0]));
  const rows =
    key && filter.kind === "qualidade" ? data.filter((row) => groups.has(row[0])) : matches;
  const total = headers.map((header, i) => {
    if (i === 0) return "Total";
    if (
      !header.endsWith("(R$)") &&
      ![
        "Linhas",
        "Sem custo",
        "Sem venda",
        "Ativas",
        "Ociosas",
        "Canceladas",
        "Em cancelamento",
      ].includes(header)
    )
      return null;
    if (rows.some((row) => row[i] === null)) return null;
    return rows.reduce((sum, row) => sum + Number(row[i]), 0);
  });
  return { headers, rows, total, note };
}
export type ReportLine = ActiveLine & {
  supplier: string;
  carrier: string;
  supplier_id: string;
  carrier_id: string;
  status: string;
};
export function financialReport(f: Filter, lines: ReportLine[], names: Map<string, string>): Table {
  const active = lines.filter((l) => l.status === "ativo");
  if (f.kind === "situacao") {
    const groups = new Map<
      string,
      {
        name: string;
        carrier: string;
        active: number;
        idle: number;
        cancelled: number;
        waiting: number;
      }
    >();
    for (const l of lines) {
      if (!["ativo", "cancelado", "em_cancelamento"].includes(l.status)) continue;
      const key = l.supplier_id + ":" + l.carrier_id;
      const item = groups.get(key) ?? {
        name: l.supplier,
        carrier: l.carrier,
        active: 0,
        idle: 0,
        cancelled: 0,
        waiting: 0,
      };
      if (l.status === "ativo") {
        item.active++;
        if (!l.client_id && !l.reseller_id) item.idle++;
      } else if (l.status === "cancelado") item.cancelled++;
      else item.waiting++;
      groups.set(key, item);
    }
    return table(
      f,
      ["Fornecedor", "Operadora", "Ativas", "Ociosas", "Em cancelamento", "Canceladas"],
      [...groups.values()]
        .sort((a, b) => b.idle - a.idle)
        .map((g) => [g.name, g.carrier, g.active, g.idle, g.waiting, g.cancelled]),
      "Situação atual por fornecedor e operadora. As ociosas são parte das ativas e estão sem cliente e sem revendedor, inclusive quando o custo é zero ou desconhecido.",
    );
  }
  if (f.kind === "fornecedores" || f.kind === "operadoras") {
    const supplier = f.kind === "fornecedores";
    const labels = new Map<string, string>();
    const direct = active
      .filter((l) => l.client_id && !l.reseller_id)
      .map((l) => {
        const id = supplier ? l.supplier_id : l.carrier_id;
        labels.set(id, supplier ? l.supplier : l.carrier);
        return { ...l, client_id: id };
      });
    const result = financialReport({ ...f, kind: "clientes" }, direct, labels);
    result.headers[0] = supplier ? "Fornecedor" : "Operadora";
    return result;
  }
  if (f.kind === "perdas" || f.kind === "pendencias") {
    const { summary } = analyzeMargins(active);
    const byId = new Map(active.map((l) => [l.id, l]));
    const ids = new Map<Cell[], string>();
    const details = f.kind === "perdas" ? summary.losses : summary.pending;
    const data = details.map((item) => {
      const l = byId.get(item.id)!;
      const row: Cell[] = [
        names.get(item.client) ?? item.client,
        l.msisdn,
        l.iccid,
        l.supplier,
        l.carrier,
        l.sale_cents || null,
        l.cost_cents,
        "balance" in item
          ? item.balance
          : item.missingCost && item.missingSale
            ? "Custo e mensalidade"
            : item.missingCost
              ? "Custo"
              : "Mensalidade",
      ];
      ids.set(row, item.id);
      return row;
    });
    const result = table(
      f,
      [
        "Cliente",
        "Linha",
        "ICCID",
        "Fornecedor",
        "Operadora",
        "Mensalidade (R$)",
        "Custo (R$)",
        f.kind === "perdas" ? "Saldo (R$)" : "Falta",
      ],
      data,
      f.kind === "perdas"
        ? "Linhas ativas de clientes diretos com venda abaixo do custo, da maior perda mensal para a menor."
        : "Linhas ativas de clientes diretos sem custo ou sem mensalidade positiva. Totais incompletos ficam em branco.",
    );
    return { ...result, lineIds: result.rows.map((row) => ids.get(row)!) };
  }
  if (f.kind === "clientes") {
    const { customers } = analyzeMargins(active);
    return table(
      f,
      [
        "Cliente",
        "Linhas",
        "Sem venda",
        "Sem custo",
        "Venda conhecida (R$)",
        "Custo conhecido (R$)",
        "Saldo (R$)",
      ],
      customers
        .sort((a, b) => (a.balance ?? Infinity) - (b.balance ?? Infinity) || b.cost - a.cost)
        .map((c) => [
          names.get(c.id) ?? c.id,
          c.linhas,
          c.sem_preco,
          c.missingCost,
          c.previsto_cents,
          c.cost,
          c.balance,
        ]),
      "Linhas ativas de clientes diretos, do menor saldo para o maior. Valores mensais estimados. Saldo em branco quando faltam preços ou custos. Totais de venda e custo incluem apenas valores conhecidos.",
    );
  }
  if (f.kind === "ociosas") {
    return table(
      f,
      ["ICCID", "Linha", "Fornecedor", "Operadora", "Mensal (R$)", "12 meses (R$)"],
      active
        .filter((l) => !l.client_id && !l.reseller_id && (l.cost_cents ?? 0) > 0)
        .sort((a, b) => b.cost_cents! - a.cost_cents!)
        .map((l) => [l.iccid, l.msisdn, l.supplier, l.carrier, l.cost_cents, l.cost_cents! * 12]),
      "Linhas ativas sem titular com custo positivo. Projeção com custo mensal constante, sem garantia de economia.",
    );
  }
  const pairs = new Map<
    string,
    { line: ReportLine; count: number; missing: number; cost: number }
  >();
  for (const l of lines) {
    if (!["ativo", "aguardando_ativacao"].includes(l.status)) continue;
    const id = l.supplier_id + ":" + l.carrier_id;
    const p = pairs.get(id) ?? { line: l, count: 0, missing: 0, cost: 0 };
    p.count++;
    if (l.cost_cents === null) p.missing++;
    else p.cost += l.cost_cents;
    pairs.set(id, p);
  }
  return table(
    f,
    ["Fornecedor", "Operadora", "Linhas", "Sem custo", "Custo conhecido (R$)"],
    [...pairs.values()]
      .sort((a, b) => b.cost - a.cost)
      .map((p) => [p.line.supplier, p.line.carrier, p.count, p.missing, p.cost]),
    "Ativas e aguardando ativação, inclusive vinculadas. Soma apenas custos cadastrados.",
  );
}

export async function workbook(data: Table, f: Filter, generated: string) {
  const X = await import("@e965/xlsx");
  const book = X.utils.book_new();
  const convert = (row: Cell[]) =>
    row.map((value, i) =>
      typeof value === "number" && data.headers[i]?.endsWith("(R$)") ? value / 100 : value,
    );
  const ws = X.utils.aoa_to_sheet([
    data.headers,
    ...data.rows.map(convert),
    ...(data.total.slice(1).some((v) => v !== null) ? [convert(data.total)] : []),
  ]);
  ws["!cols"] = data.headers.map((h) => ({ wch: Math.max(23, h.length + 4) }));
  ws["!autofilter"] = {
    ref: X.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: data.rows.length, c: data.headers.length - 1 },
    }),
  };
  data.headers.forEach((h, c) => {
    if (h.endsWith("(R$)"))
      for (let r = 1; r <= data.rows.length + 1; r++) {
        const cell = ws[X.utils.encode_cell({ r, c })];
        if (cell) cell.z = '"R$" #,##0.00';
      }
  });
  X.utils.book_append_sheet(book, ws, "Dados");
  const info = X.utils.aoa_to_sheet([
    ["Relatório", titles[f.kind]],
    ["Gerado em Brasília", generated],
    ["Pesquisa", f.q || "Todas"],
    ["De", f.from || "Sem limite"],
    ["Até", f.to || "Sem limite"],
    ["Registros", data.rows.length],
    ["Critério", data.note],
  ]);
  info["!cols"] = [{ wch: 26 }, { wch: 110 }];
  X.utils.book_append_sheet(book, info, "Critérios");
  return X.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
}
