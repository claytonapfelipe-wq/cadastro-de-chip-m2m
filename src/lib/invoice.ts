import { z } from "zod";
import { identifierCell, IMPORT_LIMITS, type ImportCell } from "./import-rules";
import { parseMoney } from "./money";
import { CHIP_LABELS, type ChipStatus } from "./chip-rules";
import { formatDateTimeBR } from "./datetime";
import { normalizeText } from "./quality";

const digits = z.string().regex(/^\d{0,32}$/);
const charge = z
  .object({
    row: z.number().int().positive(),
    iccid: digits,
    phone: digits,
    cents: z.number().int().min(0).max(100000000),
  })
  .strict()
  .refine((v) => v.iccid || v.phone);
export const invoiceSchema = z
  .object({
    supplier: z.string().uuid(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    charges: z.array(charge).min(1).max(IMPORT_LIMITS.rows),
  })
  .strict();
export type Invoice = z.infer<typeof invoiceSchema>;
export type Mapping = { iccid: number; phone: number; amount: number };
export function detectColumns(header: ImportCell[]): Mapping {
  const names = header.map((c) => normalizeText(String(c.value ?? "")));
  const find = (pattern: RegExp) => names.findIndex((n) => pattern.test(n));
  return {
    iccid: find(/^iccid$/),
    phone: find(/^(linha|msisdn|telefone|numero|numerodalinha)$/),
    amount: find(/^(valor|valorcobrado|valortotal|mensalidade|cobranca|total)r?$/),
  };
}
function phoneKey(value: string) {
  const n = value.replace(/[() .+\s-]/g, "");
  return /^55\d{10,11}$/.test(n) ? n.slice(2) : n;
}
export function readCharges(
  grid: ImportCell[][],
  header: number,
  map: Mapping,
): Invoice["charges"] {
  const indexes = Object.values(map).filter((i) => i >= 0);
  if (
    map.amount < 0 ||
    (map.iccid < 0 && map.phone < 0) ||
    indexes.length !== new Set(indexes).size
  )
    throw new Error("Escolha colunas diferentes para valor e pelo menos um identificador.");
  const charges: Invoice["charges"] = [];
  for (let i = header + 1; i < grid.length; i++) {
    const cells = grid[i]!;
    if (
      cells.every((c) => c.kind === "blank" || (c.kind === "text" && !String(c.value ?? "").trim()))
    )
      continue;
    try {
      const iccid = identifierCell(cells[map.iccid]);
      const phone = identifierCell(cells[map.phone]).replace(/[() .+\s-]/g, "");
      if (
        (!iccid && !phone) ||
        !digits.safeParse(iccid).success ||
        !digits.safeParse(phone).success
      )
        throw new Error("Confira o ICCID ou o número da linha.");
      const cell = cells[map.amount];
      const raw = String(cell?.value ?? "").trim();
      const cents =
        cell?.kind === "number" &&
        typeof cell.value === "number" &&
        Math.abs(cell.value * 100 - Math.round(cell.value * 100)) < 0.000001
          ? Math.round(cell.value * 100)
          : cell?.kind === "text" &&
              /^(?:R\$\s*)?(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/i.test(raw)
            ? parseMoney(raw)
            : null;
      if (typeof cents !== "number" || cents < 0 || cents > 100000000)
        throw new Error("Use uma cobrança em reais, sem fórmula, com até duas casas decimais.");
      charges.push({ row: i + 1, iccid, phone, cents });
    } catch (e) {
      throw new Error(
        "Linha " + (i + 1) + " — " + (e instanceof Error ? e.message : "Dados inválidos"),
      );
    }
  }
  if (!charges.length) throw new Error("Nenhuma cobrança abaixo do cabeçalho.");
  return charges;
}
type Chip = {
  id: string;
  iccid: string;
  msisdn: string | null;
  cost_cents: number | null;
  status: ChipStatus;
  cancellation_effective_at: string | null;
};
export function reconcile(charges: Invoice["charges"], chips: Chip[]) {
  const byId = new Map<string, Chip[]>(),
    byPhone = new Map<string, Chip[]>();
  function add(index: Map<string, Chip[]>, key: string, c: Chip) {
    if (!key) return;
    const list = index.get(key) ?? [];
    list.push(c);
    index.set(key, list);
  }
  for (const chip of chips) {
    add(byId, chip.iccid, chip);
    add(byPhone, phoneKey(chip.msisdn ?? ""), chip);
  }
  const counts = new Map<string, number>();
  const matches = charges.map((item) => {
    const phone = phoneKey(item.phone);
    const candidates = (item.iccid ? byId.get(item.iccid) : byPhone.get(phone)) ?? [];
    const chip = candidates.length === 1 ? candidates[0] : undefined;
    const key = chip?.id ?? (item.iccid ? "i" + item.iccid : "p" + phone);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { item, phone, key, chip, ambiguous: candidates.length > 1 };
  });
  return matches.map(({ item, phone, key, chip, ambiguous }) => {
    const issues: string[] = [];
    if (counts.get(key)! > 1) issues.push("Possível duplicidade");
    if (!chip) issues.push(ambiguous ? "Identificador ambíguo" : "Não localizada no fornecedor");
    if (chip && phone && phoneKey(chip.msisdn ?? "") !== phone)
      issues.push("Linha divergente do ICCID");
    if (chip && chip.status !== "ativo") issues.push(CHIP_LABELS[chip.status]);
    const cost = chip?.cost_cents ?? null;
    const diff = cost === null ? null : item.cents - cost;
    if (chip && cost === null) issues.push("Custo ausente");
    if (diff) issues.push(diff > 0 ? "Acima do custo" : "Abaixo do custo");
    return {
      ...item,
      registered: chip?.iccid ?? "",
      cost,
      diff,
      cancelled: chip?.cancellation_effective_at
        ? formatDateTimeBR(chip.cancellation_effective_at)
        : "",
      issues: issues.join(" · "),
    };
  });
}
export type InvoiceResult = ReturnType<typeof reconcile>;
export async function invoiceWorkbook(rows: InvoiceResult, supplier: string, month: string) {
  const X = await import("@e965/xlsx");
  const book = X.utils.book_new();
  for (const [name, list] of [
    ["Revisar", rows.filter((r) => r.issues)],
    ["Todas", rows],
  ] as const) {
    const ws = X.utils.aoa_to_sheet([
      [
        "Fornecedor",
        "Competência",
        "Registro",
        "ICCID informado",
        "Linha",
        "ICCID cadastrado",
        "Cobrado (R$)",
        "Custo (R$)",
        "Diferença (R$)",
        "Cancelamento (Brasília)",
        "Análise",
      ],
      ...list.map((r) => [
        supplier,
        month,
        r.row,
        r.iccid,
        r.phone,
        r.registered,
        r.cents / 100,
        r.cost === null ? null : r.cost / 100,
        r.diff === null ? null : r.diff / 100,
        r.cancelled,
        r.issues || "Sem divergência",
      ]),
    ]);
    ws["!cols"] = [30, 16, 12, 26, 20, 26, 18, 18, 18, 28, 65].map((wch) => ({ wch }));
    ws["!autofilter"] = { ref: "A1:K" + (list.length + 1) };
    for (let i = 2; i <= list.length + 1; i++)
      for (const col of ["G", "H", "I"]) {
        const cell = ws[col + i];
        if (cell) cell.z = '"R$" #,##0.00';
      }
    X.utils.book_append_sheet(book, ws, name);
  }
  return X.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
}
