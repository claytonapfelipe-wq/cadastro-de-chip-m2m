import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import {
  saveResellerSchema,
  resellerCountSchema,
  previewResellerCountSchema,
} from "@/lib/reseller-contracts";

export const resellersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).listResellers(context.supabase, context.userId),
    ),
  );

export const saveResellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof saveResellerSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).saveReseller(context.supabase, context.userId, data),
    ),
  );

export const previewResellerCountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof previewResellerCountSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).previewResellerCount(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const saveResellerCountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof resellerCountSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).saveResellerCount(context.supabase, context.userId, data),
    ),
  );
