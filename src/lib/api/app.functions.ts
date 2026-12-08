import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createUserSchema, setActiveSchema, updateUserSchema } from "@/lib/user-rules";
import { safeOperation } from "./customers.functions";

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

/* ---------------------------------------------------------------------
 * Convites de colaborador e sincronização dos avisos
 * ------------------------------------------------------------------- */

export const inviteInfoFn = createServerFn({ method: "GET" })
  .inputValidator((i: { token: string }) => ({ token: String(i?.token ?? "") }))
  .handler(({ data }) =>
    safeOperation(async () => {
      const { createAnonServerClient } = await import("./clients.server");
      const sb = createAnonServerClient();
      const { data: r, error } = await sb.rpc("invite_info" as never, {
        p_token: data.token,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as { valido: boolean; motivo?: string; papel?: string };
    }),
  );

export const acceptInviteFn = createServerFn({ method: "POST" })
  .inputValidator(
    (i: { token: string; username: string; full_name: string; email: string; password: string; cpf?: string | undefined }) => i,
  )
  .handler(({ data }) =>
    safeOperation(async () => {
      const { createAnonServerClient } = await import("./clients.server");
      const sb = createAnonServerClient();
      const { data: r, error } = await sb.rpc("accept_invite" as never, {
        p_token: data.token,
        p_username: data.username,
        p_full_name: data.full_name,
        p_email: data.email,
        p_password: data.password,
        p_cpf: data.cpf ?? null,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        ok: boolean;
        username: string;
        email_confirmacao?: { enviado: boolean; motivo?: string };
        email_aviso_admin?: { enviado: boolean; motivo?: string };
      };
    }),
  );

export const createInviteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { dias?: number; note?: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("create_invite" as never, {
        p_dias: data.dias ?? 7,
        p_note: data.note ?? null,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as { token: string; expira_em: string };
    }),
  );

export const listInvitesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("list_invites" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        token: string; role: string; note: string | null; created_at: string;
        expires_at: string; used_at: string | null; usado_por: string | null; valido: boolean;
      }[];
    }),
  );

export const revokeInviteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { token: string }) => ({ token: String(i?.token ?? "") }))
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { error } = await context.supabase.rpc("revoke_invite" as never, {
        p_token: data.token,
      } as never);
      if (error) throw new Error(error.message);
      return { ok: true };
    }),
  );

export const syncStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("notification_sync_status" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        colaboradores: {
          id: string; nome: string; username: string; email: string | null;
          active: boolean; role: string; recebe_email: boolean; recebe_push: boolean;
          aparelhos: number; tem_cpf: boolean;
        }[];
        resumo: { total: number; com_email: number; com_papel: number; com_aparelho: number; sem_papel: number };
      };
    }),
  );
