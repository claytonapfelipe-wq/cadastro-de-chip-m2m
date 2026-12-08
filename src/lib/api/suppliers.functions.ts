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
