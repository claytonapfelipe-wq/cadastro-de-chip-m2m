import { z } from "zod";
export const financialFilter = z.object({
  group: z.enum([
    "estoque",
    "uso",
    "livres",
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
  q: z.string().regex(/^\d{0,32}$/),
});
export type FinancialFilter = z.infer<typeof financialFilter>;
export const financialTitles: Record<FinancialFilter["group"], string> = {
  estoque: "Linhas ativas e aguardando ativação",
  uso: "Linhas ativas em uso",
  ociosas: "Ativas sem titular com custo positivo",
  livres: "Linhas ativas sem titular",
  clientes: "Linhas ativas de clientes",
  mensalidades: "Clientes com mensalidade faltante",
  custo: "Linhas sem custo cadastrado",
  custoAtivo: "Linhas ativas com custo ausente ou zerado",
  venda: "Linhas em uso sem venda",
  cancelamento: "Linhas com taxa de cancelamento",
  reativacao: "Linhas com taxa de reativação",
};
export const pageSize = 15;
