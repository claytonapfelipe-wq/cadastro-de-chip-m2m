import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;

/**
 * Cadastro de colaborador com aprovação do administrador.
 *
 * A conta é criada pelo servidor, mas nasce SEM perfil e SEM papel: assim ela
 * não entra no sistema nem recebe aviso nenhum. Só depois que um administrador
 * aprova é que o perfil e o papel nascem e a pessoa passa a ter acesso.
 */

export async function isUsernameOrEmailTaken(admin: DB, username: string, email: string) {
  const [p, u] = await Promise.all([
    admin.from("profiles").select("id").ilike("username", username).maybeSingle(),
    admin.from("profiles").select("id").ilike("email", email).maybeSingle(),
  ]);
  if (p.data || u.data) return true;
  const { data: req } = await admin
    .from("signup_requests" as never)
    .select("id")
    .or(`username.ilike.${username},email.ilike.${email}`)
    .maybeSingle();
  return !!req;
}

export async function registerSignup(
  admin: DB,
  input: {
    username: string;
    full_name: string;
    email: string;
    password: string;
    cpf?: string | undefined;
  },
) {
  if (await isUsernameOrEmailTaken(admin, input.username, input.email))
    throw new AppError("Este usuário ou e-mail já está cadastrado. Se for seu, procure o administrador.");

  const { data: created, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
  });
  if (error || !created.user) {
    throw new AppError(
      /already|exists|registered/i.test(error?.message ?? "")
        ? "Este e-mail já tem uma conta. Fale com o administrador."
        : "Não foi possível criar o cadastro. Tente novamente.",
    );
  }
  const id = created.user.id;

  const { error: re } = await admin.rpc("register_signup_request" as never, {
    p_user: id,
    p_username: input.username,
    p_full_name: input.full_name,
    p_email: input.email,
    p_cpf: input.cpf ?? null,
  } as never);
  if (re) {
    await admin.auth.admin.deleteUser(id).catch(() => undefined);
    throw new AppError("Não foi possível registrar o cadastro. Tente novamente.");
  }

  return { ok: true, precisa_aprovacao: true };
}

export async function signupRequests(caller: DB) {
  const { data, error } = await caller.rpc("signup_requests_list" as never);
  if (error) throw new AppError(error.message);
  return data as unknown as {
    id: string;
    user_id: string;
    username: string;
    full_name: string;
    email: string;
    cpf: string | null;
    status: string;
    created_at: string;
    reviewed_at: string | null;
    review_note: string | null;
    tem_conta: boolean;
    tem_perfil: boolean;
  }[];
}

export async function approveSignup(caller: DB, userId: string, role: string) {
  const { data, error } = await caller.rpc("approve_signup" as never, {
    p_user: userId,
    p_role: role,
  } as never);
  if (error) throw new AppError(error.message);
  return data as unknown as { ok: boolean; email: { enviado: boolean; motivo?: string } };
}

export async function rejectSignup(caller: DB, userId: string, note?: string | undefined) {
  const { data, error } = await caller.rpc("reject_signup" as never, {
    p_user: userId,
    p_note: note ?? null,
  } as never);
  if (error) throw new AppError(error.message);
  return data as unknown as { ok: boolean; email: { enviado: boolean; motivo?: string } };
}

/** O administrador informa o CPF de uma conta já existente. */
export async function adminSetCpf(caller: DB, userId: string, cpf: string) {
  const { error } = await caller.rpc("admin_set_cpf" as never, {
    p_user: userId,
    p_cpf: cpf,
  } as never);
  if (error) throw new AppError(error.message);
  return { ok: true };
}
