import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { operationPin, requireSupabaseAuth } from "./pin-middleware";
import { safeOperation } from "./customers.functions";
import {
  confirmedMovementSchema,
  setChipsSchema,
  transferLineSchema,
  saveChargesSchema,
  detailSchema,
} from "@/lib/reseller-contracts";

export const resellerDashboardFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).resellerDashboard(
        context.supabase,
        context.userId,
      ),
    ),
  );

export const resellerDetailFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof detailSchema>) => detailSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).resellerDetail(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const addResellerMovementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof confirmedMovementSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).addResellerMovement(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const setResellerChipsFn = createServerFn({ method: "POST" })
  .middleware([operationPin("partner")])
  .inputValidator((i: z.input<typeof setChipsSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).setResellerChips(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const saveResellerChargesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof saveChargesSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).saveResellerCharges(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const availableChipsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).availableChips(
        context.supabase,
        context.userId,
      ),
    ),
  );

const resellerOnly = z.object({ reseller: z.string().uuid() }).strict();

export const resellerChargesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof resellerOnly>) => resellerOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).resellerCharges(
        context.supabase,
        context.userId,
        data.reseller,
      ),
    ),
  );

export const resellerMovementsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof detailSchema>) => detailSchema.required().parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).resellerMovements(
        context.supabase,
        context.userId,
        data.reseller,
        data.competence,
      ),
    ),
  );

export const linkedResellerChipsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof resellerOnly>) => resellerOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-operations.server")).linkedResellerChips(
        context.supabase,
        context.userId,
        data.reseller,
      ),
    ),
  );

export const monthReviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { reseller: string; competence: string }) => detailSchema.required().parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const r = await context.supabase.rpc(
        "reseller_month_review" as never,
        { p_reseller: data.reseller, p_competence: data.competence } as never,
      );
      if (r.error) throw Error("Falha ao consultar os movimentos do mês.");
      const { reviewSchema } = await import("@/lib/reseller-review");
      return reviewSchema.parse(r.data);
    }),
  );

export const transferLineFn = createServerFn({method:"POST"})
  .middleware([operationPin("always")])
  .inputValidator((i:z.input<typeof transferLineSchema>)=>transferLineSchema.parse(i))
  .handler(({data,context})=>safeOperation(async()=>
    (await import("./reseller-operations.server")).transferLine(context.supabase,context.userId,data)
  ));
