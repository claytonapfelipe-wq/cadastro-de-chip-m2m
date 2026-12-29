import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { operationPin, requireSupabaseAuth } from "./pin-middleware";
import { safeOperation } from "./customers.functions";
import { resendCancellationSchema, listAttemptsSchema } from "@/lib/cancellation-attempts";

export const resendCancellationFn = createServerFn({ method: "POST" })
  .middleware([operationPin("carrier")])
  .inputValidator((i: z.input<typeof resendCancellationSchema>) =>
    resendCancellationSchema.parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).resendCancellation(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const listCancellationAttemptsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof listAttemptsSchema>) => listAttemptsSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).listCancellationAttempts(
        context.supabase,
        context.userId,
        data.chip,
      ),
    ),
  );
