import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";

/**
 * Aba de Reativação.
 *
 * Regra do dono (15/12/2026): toda linha cancelada fica disponível aqui. Ela
 * sai daqui de duas formas — voltando a funcionar, ou indo para descarte.
 * Linha substituída não entra: ela foi trocada por outra, não é caso de
 * reativar.
 */

export const reativacaoFiltro = z.object({
  q: z.string().trim().max(100).default(""),
  supplier: z.string().uuid().nullish(),
  page: z.number().int().min(0).max(100000).default(0),
});

export type ReativacaoFiltro = z.input<typeof reativacaoFiltro>;

export type LinhaReativavel = {
  id: string;
  /** Controle de concorrência: o banco recusa se outra pessoa mexeu antes. */
  revision: number;
  iccid: string;
  msisdn: string | null;
  imei: string | null;
  status: "cancelado" | "reativacao_solicitada";
  cancellation_effective_at: string | null;
  reactivation_requested_at: string | null;
  cancellation_fee_cents: number;
  reactivation_fee_cents: number;
  cost_cents: number | null;
  sale_cents: number | null;
  exit_kind: string | null;
  fornecedor: string;
  operadora: string;
  prazo_reativacao?: string | null;
  revendedor?: string | null;
  ultimo_cliente: string | null;
  pedido_feito: boolean;
  dias_cancelado: number;
};

export type ReativacaoResposta = {
  rows: LinhaReativavel[];
  total: number;
  page: number;
  pageSize: number;
  counts: { disponiveis: number; pedidas: number };
  custo_reativar_cents: number;
};

export const linhasParaReativarFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: ReativacaoFiltro | undefined) => reativacaoFiltro.parse(i ?? {}))
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc(
        "linhas_para_reativar" as never,
        { p_data: data } as never,
      );
      if (error) throw new Error(error.message);
      return r as unknown as ReativacaoResposta;
    }),
  );

/** Painel de números da aba de cancelamentos. */
export const cancelamentosPainelFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("cancelamentos_painel" as never, {} as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        aguardando_cancelamento: number;
        aguardando_prazo_vencido: number;
        aguardando_no_prazo: number;
        canceladas: number;
        canceladas_hoje: number;
        canceladas_30d: number;
        pendentes_ativacao: number;
        pendentes_ativacao_prazo_vencido: number;
        pendentes_ativacao_proximas: number;
        reativacao_solicitada: number;
        disponiveis_reativacao: number;
        reativadas: number;
        inativas: number;
        descartadas: number;
        pedidos: number;
        pedidos_com_linha_pendente: number;
        linhas_em_pedido: number;
      };
    }),
  );

/** As linhas de um pedido, com ICCID e quando conferir de novo. */
export const pedidoLinhasFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { batch: string }) => z.object({ batch: z.string().uuid() }).parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("pedido_linhas" as never, {
        p_batch: data.batch,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        id: string;
        iccid: string;
        msisdn: string | null;
        status: string;
        status_label: string;
        sent_at: string | null;
        conferir_em: string | null;
        ja_podia_conferir: boolean;
        conferido_em: string | null;
      }[];
    }),
  );

/** Linhas em cancelamento que não vieram de um pedido (as da importação). */
export const linhasEmCancelamentoFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc(
        "linhas_em_cancelamento" as never,
        { p_limite: 500 } as never,
      );
      if (error) throw new Error(error.message);
      const rows = data as unknown as {
        id: string;
        iccid: string;
        msisdn: string | null;
        fornecedor: string;
        operadora: string;
        sent_at: string | null;
        conferir_em: string | null;
        ja_podia_conferir: boolean;
        dias_esperando: number;
        /** Para abrir a conferência sem sair da aba de cancelamentos. */
        revision: number;
        purchase_date: string | null;
        activation_date: string | null;
        activation_deadline: string | null;
        status: string;
        alert_key: string;
      }[];
      const costs = new Map<string, number | null>();
      // Limita o tamanho da URL e mantém a conferência disponível se faltar custo.
      for (let i = 0; i < rows.length; i += 100) {
        const page = await context.supabase.from("chips").select("id,cost_cents")
          .eq("status","em_cancelamento").in("id", rows.slice(i,i+100).map(row => row.id));
        for (const chip of page.data ?? []) costs.set(chip.id, chip.cost_cents);
      }
      return rows.map(row => ({...row, cost_cents: costs.get(row.id) ?? null}));
    }),
  );

export const prazoReativacaoFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => safeOperation(async () => {
    const { data, error } = await context.supabase.rpc("reactivation_preview" as never);
    if (error || !data) throw new Error("Não foi possível calcular o prazo.");
    return data as unknown as string;
  }));
