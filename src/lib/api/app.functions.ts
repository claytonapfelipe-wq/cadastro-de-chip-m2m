import {loginInput,manageInput,recoveryInput} from "@/lib/pin";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireActionPin, requireSupabaseAuth } from "./pin-middleware";
import {
  createUserSchema,
  setActiveSchema,
  updateUserSchema,
  setCpfSchema,
  usernameSchema,
  passwordSchema,
  cpfSchema,
  type AppRole,
} from "@/lib/user-rules";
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
  .inputValidator((i:z.input<typeof loginInput>)=>loginInput.parse(i))
  .handler(({ data }) =>
    run(async () => {
      const req = getRequest();
      const ip =
        req?.headers.get("cf-connecting-ip") ??
        req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "desconhecido";
      return (await import("./pin.server")).pinLogin(data, ip);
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
  .middleware([requireActionPin])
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
  .middleware([requireActionPin])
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
  .middleware([requireActionPin])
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
  .inputValidator((i: { page: number; actor?: string }) =>
    z
      .object({
        page: z.number().int().min(0).max(10000),
        actor: z.union([z.string().uuid(), z.literal("unassigned"), z.literal("")]).optional(),
      })
      .parse(i),
  )
  .handler(({ data, context }) =>
    run(async () =>
      (await import("./core.server")).listAudit(
        context.supabase,
        await admin(),
        context.userId,
        data.page,
        data.actor,
      ),
    ),
  );

/* ---------------------------------------------------------------------
 * Sincronização dos avisos
 *
 * O link de convite foi removido em 08/12/2026: o dono decidiu criar o
 * acesso de cada colaborador ele mesmo (Colaboradores › Novo usuário) e,
 * para quem chegar sozinho, usar o cadastro com aprovação (/cadastro).
 * ------------------------------------------------------------------- */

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

/* ---------------------------------------------------------------------
 * Cadastro com aprovação do administrador (08/12/2026)
 * ------------------------------------------------------------------- */

export const signupSchema = z.object({
  username: usernameSchema,
  full_name: z.string().trim().min(2, "Informe o nome completo.").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  password: passwordSchema,
  cpf: cpfSchema.optional(),
});

/** Público: quem não tem conta pede acesso. Fica pendente até o administrador aprovar. */
export const registerSignupFn = createServerFn({ method: "POST" })
  .inputValidator((i: z.input<typeof signupSchema>) => signupSchema.parse(i))
  .handler(({ data }) =>
    safeOperation(async () =>
      (await import("./signup.server")).registerSignup(await admin(), data),
    ),
  );

export const signupRequestsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./signup.server")).signupRequests(context.supabase)),
  );

export const approveSignupFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((i: { userId: string; role: AppRole }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./signup.server")).approveSignup(context.supabase, data.userId, data.role),
    ),
  );

export const rejectSignupFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((i: { userId: string; note?: string | undefined }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./signup.server")).rejectSignup(context.supabase, data.userId, data.note),
    ),
  );

export const adminSetCpfFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((i: { id: string; cpf: string }) => setCpfSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./signup.server")).adminSetCpf(context.supabase, data.id, data.cpf),
    ),
  );

export const managePinFn=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
 .inputValidator((i:z.input<typeof manageInput>)=>manageInput.parse(i))
 .handler(({context,data})=>run(async()=>(await import("./pin.server")).managePin(context,data)));
export const recoverPinFn=createServerFn({method:"POST"})
 .inputValidator((i:z.input<typeof recoveryInput>)=>recoveryInput.parse(i))
 .handler(({data})=>run(async()=>(await import("./pin.server")).recover(data)));

const accessInput = z.discriminatedUnion("op", [
  z.object({ op: z.literal("block"), ids: z.array(z.string().uuid()).min(1) }),
  z.object({
    op: z.literal("password"),
    id: z.string().uuid(),
    password: passwordSchema.optional(),
  }),
]);
export const staffAccessFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((i: z.input<typeof accessInput>) => accessInput.parse(i))
  .handler(({ context, data }) =>
    run(async () =>
      (await import("./core.server")).staffAccess(
        context.supabase,
        await admin(),
        context.userId,
        data,
      ),
    ),
  );
