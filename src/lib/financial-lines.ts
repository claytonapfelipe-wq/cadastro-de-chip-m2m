import { z } from "zod";
export const financialFilter = z.object({
  group: z.enum([
    "estoque",
    "uso",
    "livres",
    "clientes",
    "mensalidades",
    "custo",
    "venda",
    "cancelamento",
    "reativacao",
  ]),
  page: z.number().int().min(0).max(100000),
  q: z.string().regex(/^\d{0,32}$/),
});
export type FinancialFilter = z.infer<typeof financialFilter>;
export const financialTitles: Record<FinancialFilter["group"], string> = {
  estoque: "Linhas ativas e aguardando ativação",
  uso: "Linhas ativas em uso",
  livres: "Linhas ativas sem titular",
  clientes: "Linhas ativas de clientes",
  mensalidades: "Clientes com mensalidade faltante",
  custo: "Linhas sem custo cadastrado",
  venda: "Linhas em uso sem venda",
  cancelamento: "Linhas com taxa de cancelamento",
  reativacao: "Linhas com taxa de reativação",
};
export const pageSize = 15;
