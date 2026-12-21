import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  alertKeySchema,
  carrierActiveSchema,
  carrierNameSchema,
  carrierSaveSchema,
  stockAckSchema,
  supplierActiveSchema,
  supplierSchema,
  supplierStockAlertSchema,
} from "@/lib/supplier-rules";
import {
  stockMinSchema,
  stockRequestSchema,
  stockRequestUndoSchema,
} from "@/lib/stock-rules";

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[fornecedores]", e instanceof Error ? e.message : "erro");
    throw new Error(
      e instanceof Error && e.message
        ? `Não foi possível concluir: ${e.message}`
        : "Ocorreu um erro inesperado. Tente novamente.",
    );
  }
}

export const listSuppliersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).listSuppliers(context.supabase, context.userId),
    ),
  );

export const saveSupplierFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof supplierSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).saveSupplier(context.supabase, context.userId, data),
    ),
  );

export const setSupplierActiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof supplierActiveSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).setSupplierActive(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const createCarrierFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof carrierNameSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).createCarrier(context.supabase, context.userId, data),
    ),
  );

export const saveCarrierFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof carrierSaveSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).saveCarrier(context.supabase, context.userId, data),
    ),
  );

export const setCarrierActiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof carrierActiveSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).setCarrierActive(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const saveSupplierStockAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof supplierStockAlertSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).saveSupplierStockAlert(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const supplierStockSummaryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).supplierStockSummary(
        context.supabase,
        context.userId,
      ),
    ),
  );

export const ackStockAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof stockAckSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).ackStockAlert(context.supabase, context.userId, data),
    ),
  );

export const unackStockAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof stockAckSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).unackStockAlert(context.supabase, context.userId, data),
    ),
  );

/* ---------------------------------------------------------------------- */
/* Central de alertas — o sino do topo                                    */
/* ---------------------------------------------------------------------- */

export const alertsFeedFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).alertsFeed(context.supabase, context.userId),
    ),
  );

export const ackAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof alertKeySchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).ackAlert(context.supabase, context.userId, data),
    ),
  );

export const unackAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof alertKeySchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).unackAlert(context.supabase, context.userId, data),
    ),
  );

/* ---------------------------------------------------------------------- */
/* Estoque por fornecedor x operadora                                     */
/* ---------------------------------------------------------------------- */

export const stockBoardFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).stockBoard(context.supabase, context.userId),
    ),
  );

/** "Não fazemos novos pedidos desta linha": tira o aviso de estoque mínimo. */
export const saveNoNewOrdersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { supplier_id: string; carrier_id: string | null; no_new_orders: boolean }) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).saveNoNewOrders(context.supabase, context.userId, data),
    ),
  );

export const saveStockMinFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof stockMinSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).saveStockMin(context.supabase, context.userId, data),
    ),
  );

export const ackStockRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof stockRequestSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).ackStockRequest(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const undoStockRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof stockRequestUndoSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).undoStockRequest(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const stockRequestsListFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { supplier?: string } | undefined) => i ?? {})
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).stockRequestsList(
        context.supabase,
        context.userId,
        data?.supplier,
      ),
    ),
  );

export const dashboardGeralFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).dashboardGeral(context.supabase, context.userId),
    ),
  );

export const cancellationCandidatesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { supplier?: string; carrier?: string; q?: string } | undefined) => i ?? {})
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).cancellationCandidates(
        context.supabase, context.userId, data,
      ),
    ),
  );

export const cancelChipsBulkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { chip_ids: string[]; reason: string; custom_reason?: string | null; note?: string | null; send_email?: boolean }) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).cancelChipsBulk(
        context.supabase, context.userId, data,
      ),
    ),
  );

export const cancellationBatchesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).cancellationBatches(context.supabase, context.userId),
    ),
  );

export const setSupplierCancellationEmailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; email: string | null }) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).setSupplierCancellationEmail(
        context.supabase, context.userId, data,
      ),
    ),
  );

/* ------------------------ Contadores de chips ---------------------------- */

export const chipsPorFornecedorFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./suppliers.server")).chipsPorFornecedor(context.supabase, context.userId),
    ),
  );

export const detalheFornecedorFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./suppliers.server")).detalheFornecedor(
        context.supabase,
        context.userId,
        data.id,
      ),
    ),
  );
