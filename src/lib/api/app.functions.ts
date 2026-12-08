import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createUserSchema, setActiveSchema, updateUserSchema } from "@/lib/user-rules";

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[app]", e instanceof Error ? e.message : "erro");
    throw new Error(
      e instanceof Error && e.message
        ? `Não foi possível concluir: ${e.message}`
        : "Ocorreu um erro inesperado. Tente novamente.",
    );
  }
}
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export const loginFn = createServerFn({ method: "POST" })
  .inputValidator((i: { identifier: string; password: string }) =>
    z.object({ identifier: z.string().max(254), password: z.string().max(200) }).parse(i),
  )
  .handler(({ data }) =>
    run(async () => {
      const core = await import("./core.server");
      const { createAnonServerClient } = await import("./clients.server");
      const req = getRequest();
      const ip =
        req?.headers.get("cf-connecting-ip") ??
        req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "desconhecido";
      return core.login(await admin(), createAnonServerClient(), data, ip);
    }),
  );

export const getMeFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () => (await import("./core.server")).getMe(context.supabase, context.userId)),
  );

export const listUsersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    run(async () =>
      (await import("./core.server")).listUsers(context.supabase, await admin(), context.userId),
    ),
  );

export const createUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof createUserSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./core.server")).createUser(
        context.supabase,
        await admin(),
        context.userId,
        data,
      ),
    ),
  );

export const updateUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof updateUserSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./core.server")).updateUser(
        context.supabase,
        await admin(),
        context.userId,
        data,
      ),
    ),
  );

export const setActiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof setActiveSchema>) => i)
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./core.server")).setActive(
        context.supabase,
        await admin(),
        context.userId,
        data,
      ),
    ),
  );

export const listAuditFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { page: number }) =>
    z.object({ page: z.number().int().min(0).max(10000) }).parse(i),
  )
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./core.server")).listAudit(
        context.supabase,
        await admin(),
        context.userId,
        data.page,
      ),
    ),
  );
