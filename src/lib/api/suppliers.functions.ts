import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { carrierNameSchema, supplierActiveSchema, supplierSchema } from "@/lib/supplier-rules";

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[fornecedores]", e instanceof Error ? e.message : "erro");
    throw new Error("Ocorreu um erro inesperado. Tente novamente.");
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
