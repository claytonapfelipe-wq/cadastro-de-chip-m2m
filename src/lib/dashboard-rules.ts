/* ===================================================================== */
/* Dashboard único — contrato com dashboard_geral()                      */
/* (arquivo: src/lib/dashboard-rules.ts)                                 */
/* ===================================================================== */
import { z } from "zod";

export const dashboardEstoqueLinhaSchema = z.object({
  supplier_id: z.string().uuid(),
  supplier_name: z.string(),
  carrier_name: z.string(),
  disponiveis: z.number().int(),
  aguardando: z.number().int(),
  estoque: z.number().int(),
  inativas: z.number().int(),
  minimo: z.number().int(),
  situacao: z.enum(["ok", "atencao", "abaixo", "zerado", "sem_pedido"]),
});

export const dashboardLinhasSchema = z.object({
  total: z.number().int(),
  ativos: z.number().int(),
  em_uso: z.number().int(),
  livres: z.number().int(),
  aguardando: z.number().int(),
  reservadas: z.number().int(),
  em_cancelamento: z.number().int(),
  cancelados: z.number().int(),
  reativacao: z.number().int(),
  inativos: z.number().int(),
  descartados: z.number().int(),
});

export const dashboardTarefasSchema = z.object({
  pendentes: z.number().int(),
  da_equipe: z.number().int(),
  atrasadas: z.number().int(),
  hoje: z.number().int(),
  sem_dono: z.number().int(),
  concluidas_hoje: z.number().int(),
  concluidas_semana: z.number().int(),
  minhas: z.number().int(),
});

export const dashboardCancelamentoSchema = z.object({
  pedidos_abertos: z.number().int(),
  processos: z.number().int(),
  atrasados: z.number().int(),
  reativacoes_pedidas: z.number().int(),
  lotes_30d: z.number().int(),
  linhas_30d: z.number().int(),
});

/** Só vem para o administrador. Para o colaborador a chave nem existe. */
export const dashboardFinanceiroSchema = z.object({
  custo_estoque_cents: z.number(),
  custo_ativo_cents: z.number(),
  custo_livre_cents: z.number(),
  custo_cancelado_cents: z.number(),
  venda_ativo_cents: z.number(),
  venda_estoque_cents: z.number(),
  lucro_ativo_cents: z.number(),
  linhas_sem_custo: z.number().int(),
  linhas_sem_venda: z.number().int(),
  /** Linhas em uso (cliente ou revendedor) sem valor de venda: o que trava o lucro. */
  vinculadas_sem_venda: z.number().int().default(0),
  taxa_cancelamento_cents: z.number(),
  cancelamentos_com_taxa: z.number().int(),
  /** A taxa unitária do momento (hoje R$ 15,00), para a tela mostrar "× N". */
  taxa_unitaria_cents: z.number().default(1500),
  taxa_reativacao_cents: z.number().default(0),
  reativacoes_com_taxa: z.number().int().default(0),
  taxa_reativacao_unitaria_cents: z.number().default(1500),
  substituicoes: z.number().int(),
  fatura_revendedores_cents: z.number(),
  faturas_abertas: z.number().int(),
  revendedores_ativos: z.number().int(),
});

export const dashboardSchema = z.object({
  estoque: z.array(dashboardEstoqueLinhaSchema),
  linhas: dashboardLinhasSchema,
  tarefas: dashboardTarefasSchema,
  cancelamento: dashboardCancelamentoSchema,
  financeiro: dashboardFinanceiroSchema.optional(),
  is_admin: z.boolean(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
export type DashboardFinanceiro = z.infer<typeof dashboardFinanceiroSchema>;
export type DashboardEstoqueLinha = z.infer<typeof dashboardEstoqueLinhaSchema>;

/* --------------------------------------------------------------------- */
/* Formatação e agrupamento                                              */
/* --------------------------------------------------------------------- */

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function reais(cents: number | null | undefined): string {
  return brl.format((cents ?? 0) / 100);
}

/** Agrupa o estoque por fornecedor, com o total de cada um. */
export function estoquePorFornecedor(rows: DashboardEstoqueLinha[]) {
  const mapa = new Map<
    string,
    {
      id: string;
      nome: string;
      disponiveis: number;
      aguardando: number;
      estoque: number;
      inativas: number;
      operadoras: DashboardEstoqueLinha[];
    }
  >();
  for (const r of rows) {
    const atual = mapa.get(r.supplier_id);
    if (atual) {
      atual.disponiveis += r.disponiveis;
      atual.aguardando += r.aguardando;
      atual.estoque += r.estoque;
      atual.inativas += r.inativas;
      atual.operadoras.push(r);
    } else {
      mapa.set(r.supplier_id, {
        id: r.supplier_id,
        nome: r.supplier_name,
        disponiveis: r.disponiveis,
        aguardando: r.aguardando,
        estoque: r.estoque,
        inativas: r.inativas,
        operadoras: [r],
      });
    }
  }
  // quem tem mais estoque primeiro: é o que a pessoa quer ver
  return [...mapa.values()].sort((a, b) => b.estoque - a.estoque);
}