import { z } from "zod";
export const financialFilter = z.object({
  group: z.enum([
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
