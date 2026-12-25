import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chipSaveSchema, chipActionSchema, chipFilterSchema } from "@/lib/chip-rules";

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[chips]", e instanceof Error ? e.message : "erro");
    throw new Error(
      e instanceof Error && e.message
        ? `Não foi possível concluir: ${e.message}`
        : "Não foi possível concluir a operação. Tente novamente.",
    );
  }
}
export const listChipsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof chipFilterSchema>) => chipFilterSchema.parse(i))
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).listChips(context.supabase, context.userId, data),
    ),
  );
export const chipOptionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () => (await import("./chips.server")).chipOptions(context.supabase, context.userId)),
  );
/** Confere IMEI em outros chips sem bloquear reutilizações legítimas. */
export const checkChipImeiFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { imei: string; excludeId?: string }) =>
    z.object({
      imei: z.string().trim().max(32),
      excludeId: z.string().uuid().optional(),
    }).parse(input),
  )
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).checkChipImei(
        context.supabase, context.userId, data.imei, data.excludeId ?? null,
      ),
    ),
  );

export const saveChipFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof chipSaveSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).saveChip(context.supabase, context.userId, data),
    ),
  );
export const chipActionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof chipActionSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).actOnChip(context.supabase, context.userId, data),
    ),
  );
export const discardChipFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).discardChip(context.supabase, context.userId, data),
    ),
  );
export const revertInactiveChipFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).revertInactiveChip(context.supabase, context.userId, data),
    ),
  );
export const disposalReasonsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./chips.server")).disposalReasons(context.supabase, context.userId),
    ),
  );
export const addDisposalReasonFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).addDisposalReason(context.supabase, context.userId, data),
    ),
  );
export const myProfileFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () => (await import("./chips.server")).myProfile(context.supabase, context.userId)),
  );
export const chipHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; page: number }) =>
    z.object({ id: z.string().uuid(), page: z.number().int().min(0).max(100000) }).parse(i),
  )
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./chips.server")).chipHistory(
        context.supabase,
        context.userId,
        data.id,
        data.page,
      ),
    ),
  );

export const stockSummaryFn=createServerFn({method:"GET"})
 .middleware([requireSupabaseAuth])
 .handler(({context})=>run(async()=>(await import("./chips.server")).stockSummary(context.supabase,context.userId)));

/* ---------------------------------------------------------------------
 * Precificação das linhas (09/12/2026)
 * ------------------------------------------------------------------- */

export const priceChipsBulkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: Record<string, unknown>) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const { data: r, error } = await context.supabase.rpc("price_chips_bulk" as never, {
        p_data: data,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as { ok: boolean; linhas: number };
    }),
  );

export const priceOneChipFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; cost_cents: number; sale_cents: number }) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const { error } = await context.supabase.rpc("price_chip" as never, {
        p_chip: data.id,
        p_custo: data.cost_cents,
        p_venda: data.sale_cents,
      } as never);
      if (error) throw new Error(error.message);
      return { ok: true };
    }),
  );

export const chipsSemValorFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () => {
      const { data, error } = await context.supabase.rpc("chips_sem_valor" as never);
      if (error) throw new Error(error.message);
      return data as unknown as { sem_custo: number; sem_venda: number; total: number };
    }),
  );

export const chipFinanceSummaryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () => {
      const { data, error } = await context.supabase.rpc("chip_finance_summary" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        total: number;
        custo_total_cents: number;
        venda_total_cents: number;
        lucro_total_cents: number;
        sem_custo: number;
        sem_venda: number;
        ativos: number;
        custo_ativos_cents: number;
        cancelados: number;
        taxa_cancelamento_cents: number;
        substituicoes: number;
        por_operadora: {
          operadora: string;
          qtd: number;
          custo_cents: number;
          venda_cents: number;
        }[];
      };
    }),
  );

/* ---------------------------------------------------------------------
 * Reajuste em massa por operadora (15/12/2026)
 *
 * `price_chips_bulk` só define valor. Reajustar parte do valor atual,
 * mostra o impacto antes e guarda de onde veio — por isso duas chamadas:
 * a prévia (que não grava) e a aplicação.
 * ------------------------------------------------------------------- */

export const priceRaisePreviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: Record<string, unknown>) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const { data: r, error } = await context.supabase.rpc("price_raise_preview" as never, {
        p_data: data,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        linhas_no_recorte: number;
        linhas_a_mudar: number;
        sem_valor_para_percentual: number;
        custo_atual_cents: number;
        custo_novo_cents: number;
        venda_atual_cents: number;
        venda_novo_cents: number;
        amostra: {
          iccid: string;
          operadora: string;
          cost_cents: number | null;
          novo_custo: number | null;
          sale_cents: number | null;
          nova_venda: number | null;
        }[];
      };
    }),
  );

export const priceRaiseApplyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: Record<string, unknown>) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const { data: r, error } = await context.supabase.rpc("price_raise_apply" as never, {
        p_data: data,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as { ok: boolean; linhas: number };
    }),
  );

export const chipPriceHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { limit?: number }) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const { data: r, error } = await context.supabase.rpc("chip_price_history" as never, {
        p_limit: Math.min(Math.max(data?.limit ?? 50, 1), 200),
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        id: number;
        campo: string;
        de_cents: number | null;
        para_cents: number;
        modo: string;
        percentual: number | null;
        motivo: string | null;
        created_at: string;
        iccid: string;
      }[];
    }),
  );
