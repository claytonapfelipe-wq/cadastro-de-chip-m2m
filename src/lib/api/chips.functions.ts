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
