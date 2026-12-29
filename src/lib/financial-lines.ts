import { z } from "zod";
export const destinations = [
  "semRevisao",
  "emEstoque",
  "interno",
  "identificar",
  "avaliarCancelamento",
] as const;
export const classification = z.object({
  id: z.string().uuid(),
  revision: z.number().int().positive(),
  kind: z.enum(destinations),
});
export type Classification = z.infer<typeof classification>;
export const financialFilter = z.object({
  group: z.enum([
    ...destinations,
    "recentes",
    "antigas",
    "identificadas",
    "inventario",
    "estoque",
    "uso",
    "livres",
    "livresComImei",
    "livresSemImei",
    "vinculadasSemImei",
    "ociosas",
    "clientes",
    "mensalidades",
    "custo",
    "custoAtivo",
    "venda",
    "cancelamento",
    "reativacao",
  ]),
  lineId: z.string().uuid().optional(),
  page: z.number().int().min(0).max(100000),
  q: z.string().regex(/^[A-Za-z0-9]{0,32}$/),
});
export type FinancialFilter = z.infer<typeof financialFilter>;
export const financialTitles: Record<FinancialFilter["group"], string> = {
  semRevisao: "Sem classificação",
  emEstoque: "Em estoque",
  interno: "Uso interno",
  identificar: "Aguardando identificação",
  avaliarCancelamento: "Candidata a cancelamento",
  recentes: "Conexão nos últimos 30 dias",
  antigas: "Última conexão há mais de 30 dias",
  identificadas: "Sem data · com IMEI ou placa",
  inventario: "Sem data, IMEI ou placa",
  estoque: "Linhas ativas e aguardando ativação",
  uso: "Linhas ativas em uso",
  ociosas: "Ativas sem titular com custo positivo",
  livres: "Linhas ativas sem titular",
  livresComImei: "Sem titular · com IMEI",
  livresSemImei: "Sem titular · sem IMEI",
  vinculadasSemImei: "Vinculadas sem IMEI",
  clientes: "Linhas ativas de clientes",
  mensalidades: "Clientes com mensalidade faltante",
  custo: "Linhas sem custo cadastrado",
  custoAtivo: "Linhas ativas com custo ausente ou zerado",
  venda: "Linhas em uso sem venda",
  cancelamento: "Linhas com taxa de cancelamento",
  reativacao: "Linhas com taxa de reativação",
};
export const pageSize = 15;

export const pendingGroups = [
  "custoAtivo",
  "mensalidades",
  "livresComImei",
  "livresSemImei",
  "vinculadasSemImei",
] as const;

export function financialSearch(value: string) {
  return value
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 32);
}

export type ReviewLine = {
  client_id: string | null;
  reseller_id: string | null;
  imei: string | null;
  vehicle_plate: string | null;
  last_connection_at: string | null;
  cost_cents: number | null;
};
export const reviewGroups = ["recentes", "antigas", "identificadas", "inventario"] as const;
export function reviewCutoff(now: number) {
  return new Date(now - 30 * 86400000).toISOString();
}
export function reviewActiveLines(lines: ReviewLine[], now: number) {
  const cutoff = Date.parse(reviewCutoff(now));
  const rows = reviewGroups.map((group) => ({ group, count: 0, cents: 0, missing: 0 }));
  for (const line of lines) {
    if (line.client_id || line.reseller_id) continue;
    const index = line.last_connection_at
      ? Date.parse(line.last_connection_at) >= cutoff
        ? 0
        : 1
      : line.imei || line.vehicle_plate
        ? 2
        : 3;
    const row = rows[index]!;
    row.count++;
    if ((line.cost_cents ?? 0) > 0) row.cents += line.cost_cents!;
    else row.missing++;
  }
  return rows;
}

export function operationalSummary(
  lines: (Pick<ReviewLine, "client_id" | "reseller_id" | "cost_cents"> & {
    operational_review: string | null;
  })[],
) {
  const rows = destinations.map((group) => ({ group, count: 0, cents: 0 }));
  for (const l of lines) {
    if (l.client_id || l.reseller_id) continue;
    const row = rows.find((r) => r.group === l.operational_review) ?? rows[0]!;
    row.count++;
    row.cents += Math.max(0, l.cost_cents ?? 0);
  }
  return rows;
}

export const batchSchema = z.object({
  kind: z.enum(destinations),
  rows: z
    .array(classification.pick({ id: true, revision: true }))
    .min(1)
    .max(pageSize)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
});
export type LineBatch = z.infer<typeof batchSchema>;
