// Lógica de servidor (somente servidor). Recebe clientes prontos para poder ser testada.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  checkStatusChange,
  createUserSchema,
  isRateLimited,
  LOGIN_LIMITS,
  setActiveSchema,
  updateUserSchema,
  type AppRole,
} from "@/lib/user-rules";
import type { z } from "zod";

type DB = SupabaseClient<Database>;
export class AppError extends Error {}

export const GENERIC_LOGIN_ERROR = "Usuário/e-mail ou senha inválidos.";
const BAN = "876000h";

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function audit(
  admin: DB,
  e: {
    actor_id: string | null;
    action: string;
    target_user_id?: string | null;
    before_data?: unknown;
    after_data?: unknown;
  },
) {
  const { error } = await admin.from("audit_log").insert({
    actor_id: e.actor_id,
    action: e.action,
    target_user_id: e.target_user_id ?? null,
    before_data: (e.before_data ?? null) as never,
    after_data: (e.after_data ?? null) as never,
  });
  if (error) throw new AppError("Falha ao registrar auditoria.");
}

// ---------- Login ----------
export async function login(
  admin: DB,
  anonClient: DB,
  input: { identifier: string; password: string },
  ip: string,
  pendingPin = false,
) {
  const identifier = input.identifier.trim().toLowerCase();
  if (!identifier || !input.password) throw new AppError("Informe usuário ou e-mail e senha.");
  const idKey = await sha256(`id:${identifier}`);
  const ipKey = await sha256(`ip:${ip}`);
  const since = new Date(Date.now() - LOGIN_LIMITS.windowMinutes * 60_000).toISOString();
  const count = async (k: string) => {
    const { count: c } = await admin
      .from("login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("key_hash", k)
      .eq("success", false)
      .gte("created_at", since);
    return c ?? 0;
  };
  if (isRateLimited(await count(idKey), await count(ipKey)))
    throw new AppError(
      `Muitas tentativas. Aguarde ${LOGIN_LIMITS.windowMinutes} minutos e tente novamente.`,
    );

  const fail = async (msg = GENERIC_LOGIN_ERROR) => {
    await admin.from("login_attempts").insert([
      { key_hash: idKey, success: false },
      { key_hash: ipKey, success: false },
    ]);
    return new AppError(msg);
  };

  let email: string | null = identifier.includes("@") ? identifier : null;
  if (!email) {
    const { data } = await admin
      .from("profiles")
      .select("email")
      .eq("username", identifier)
      .maybeSingle();
    email = data?.email ?? null;
  }
  if (!email) throw await fail();

  const { data, error } = await anonClient.auth.signInWithPassword({
    email,
    password: input.password,
  });
  if (error || !data.session || !data.user) throw await fail();

  const { data: active } = await admin.rpc("is_active_user", { _user_id: data.user.id });
  if (!active) {
    await admin.auth.admin.signOut(data.session.access_token).catch(() => undefined);
    throw await fail("Conta sem acesso liberado ou desativada. Procure um administrador.");
  }
  await admin.from("login_attempts").delete().eq("key_hash", idKey);
  if (pendingPin) return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
  const { data: isAdmin } = await admin.rpc("is_active_admin", { _user_id: data.user.id });
  await audit(admin, { actor_id: data.user.id, action: isAdmin ? "login_administrador" : "login" });
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
}

// ---------- Contexto do usuário ----------
export async function getMe(caller: DB, userId: string) {
  const { data: profile } = await caller
    .from("profiles")
    .select("id, username, full_name, email, active")
    .eq("id", userId)
    .maybeSingle();
  const { data: roleRow } = await caller
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile || !profile.active || !roleRow)
    throw new AppError("Conta sem acesso liberado ou desativada.");
  return { ...profile, role: roleRow.role as AppRole };
}

export async function requireActiveAdmin(caller: DB, userId: string) {
  const { data, error } = await caller.rpc("is_active_admin", { _user_id: userId });
  if (error || data !== true) throw new AppError("Acesso restrito a administradores ativos.");
}

async function activeAdminCount(admin: DB) {
  const { data } = await admin
    .from("user_roles")
    .select("user_id, profiles!inner(active)")
    .eq("role", "administrador");
  return (data ?? []).filter((r) => (r.profiles as unknown as { active: boolean }).active).length;
}

async function snapshot(admin: DB, id: string, actorId: string) {
  const { data: p } = await admin
    .from("profiles")
    .select("id, username, full_name, email, active")
    .eq("id", id)
    .maybeSingle();
  if (!p) throw new AppError("Usuário não encontrado.");
  const { data: r } = await admin.from("user_roles").select("role").eq("user_id", id).maybeSingle();
  const { data: cpfs } = await admin.rpc("user_cpfs" as never, { p_ids: [id], p_actor: actorId } as never);
  const cpf = Array.isArray(cpfs) && cpfs[0] ? (cpfs[0] as { cpf: string | null }).cpf : null;
  return { ...p, cpf, role: (r?.role ?? "colaborador") as AppRole };
}

async function isTaken(admin: DB, username: string, email: string, exceptId: string | null, cpf?: string | null) {
  const campos: [string, string][] = [
    ["username", username],
    ["email", email],
  ];
  // CPF nao pode repetir entre usuarios: ele e a conferencia do descarte.
  if (cpf) campos.push(["cpf", cpf]);
  for (const [col, val] of campos) {
    let q = admin.from("profiles").select("id").eq(col, val);
    if (exceptId) q = q.neq("id", exceptId);
    const { data } = await q.limit(1);
    if (data && data.length) return true;
  }
  return false;
}

// ---------- Gestão de usuários (admin) ----------
export async function listUsers(caller: DB, admin: DB, actorId: string) {
  await requireActiveAdmin(caller, actorId);
  const { data, error } = await admin
    .from("profiles")
    .select("id, username, full_name, email, active, created_at, updated_at")
    .order("full_name")
    .limit(500);
  if (error) throw new AppError("Falha ao listar usuários.");
  const { data: roles } = await admin.from("user_roles").select("user_id, role").limit(1000);
  const map = new Map((roles ?? []).map((r) => [r.user_id, r.role]));
  const { data: cpfs } = await admin.rpc("user_cpfs" as never, { p_ids: (data ?? []).map((u) => u.id), p_actor: actorId } as never);
  const cpfMap = new Map((Array.isArray(cpfs) ? cpfs : []).map((x: { id: string; cpf: string | null }) => [x.id, x.cpf]));
  return (data ?? []).map((u) => ({ ...u, cpf: cpfMap.get(u.id) ?? null, role: (map.get(u.id) ?? null) as AppRole | null }));
}

export async function createUser(
  caller: DB,
  admin: DB,
  actorId: string,
  raw: z.input<typeof createUserSchema>,
) {
  await requireActiveAdmin(caller, actorId);
  const input = createUserSchema.parse(raw);
  if (await isTaken(admin, input.username, input.email, null, input.cpf))
    throw new AppError("Já existe um usuário com este nome de usuário ou e-mail.");
  const { data: created, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
  });
  if (error || !created.user)
    throw new AppError("Não foi possível criar a conta. Verifique se o e-mail já está em uso.");
  const id = created.user.id;
  const p = await admin
    .from("profiles")
    .insert({
      id,
      username: input.username,
      full_name: input.full_name,
      email: input.email,
      created_by: actorId,
    });
  const r = p.error ? p : await admin.from("user_roles").insert({ user_id: id, role: input.role });
  if (!p.error && input.cpf) {
    const { error: ce } = await admin.rpc("set_user_cpf" as never, { p_user_id: id, p_cpf: input.cpf, p_actor: actorId } as never);
    if (ce) throw new AppError(`Usuário criado, mas o CPF não foi salvo: ${ce.message}`);
  }
  if (p.error || r.error) {
    await admin.auth.admin.deleteUser(id);
    throw new AppError("Não foi possível salvar o perfil do usuário.");
  }
  const after = await snapshot(admin, id, actorId);
  await audit(admin, {
    actor_id: actorId,
    action: "usuario_criado",
    target_user_id: id,
    after_data: after,
  });
  return after;
}

export async function updateUser(
  caller: DB,
  admin: DB,
  actorId: string,
  raw: z.input<typeof updateUserSchema>,
) {
  await requireActiveAdmin(caller, actorId);
  const input = updateUserSchema.parse(raw);
  const before = await snapshot(admin, input.id, actorId);
  const msg = checkStatusChange({
    actorId,
    targetId: input.id,
    targetIsActiveAdmin: before.active && before.role === "administrador",
    activeAdminCount: await activeAdminCount(admin),
    nextActive: before.active,
    nextRole: input.role,
  });
  if (msg) throw new AppError(msg);
  if (await isTaken(admin, input.username, input.email, input.id, input.cpf))
    throw new AppError("Já existe outro usuário com este nome de usuário ou e-mail.");
  const authPatch: { email?: string; password?: string; email_confirm?: boolean } = {};
  if (input.email !== before.email)
    Object.assign(authPatch, { email: input.email, email_confirm: true });
  if (input.password && before.role==="colaborador" && actorId!==input.id) {
    const {error} = await admin.rpc("staff_access" as never,{actor:actorId,targets:[input.id],operation:"password"} as never);
    if(error) throw new AppError("Não foi possível encerrar as sessões. Atualize o cadastro.");
  }
  if (input.password) authPatch.password = input.password;
  if (Object.keys(authPatch).length) {
    const { error } = await admin.auth.admin.updateUserById(input.id, authPatch);
    if (error) throw new AppError(`Não foi possível atualizar as credenciais da conta: ${error.message}`);
  }
  const { error: pe } = await admin
    .from("profiles")
    .update({ username: input.username, full_name: input.full_name, email: input.email })
    .eq("id", input.id);
  if (pe) throw new AppError(`Não foi possível atualizar o perfil: ${pe.message}`);
  if (input.cpf && input.cpf !== ((before as { cpf?: string | null }).cpf ?? "")) {
    const { error: ce } = await admin.rpc("set_user_cpf" as never, { p_user_id: input.id, p_cpf: input.cpf, p_actor: actorId } as never);
    if (ce) {
      // A causa real do banco vai para a tela. Antes virava sempre
      // "Nao foi possivel salvar o CPF" e o motivo se perdia.
      console.error("[usuarios] cpf:", ce.code, ce.message, ce.details);
      throw new AppError(`Não foi possível salvar o CPF: ${ce.message || "erro desconhecido no banco."}`);
    }
  }
  if (input.role !== before.role) {
    const { error: re } = await admin
      .from("user_roles")
      .update({ role: input.role })
      .eq("user_id", input.id);
    if (re) throw new AppError(`Não foi possível atualizar o perfil de acesso: ${re.message}`);
  }
  const after = await snapshot(admin, input.id, actorId);
  await audit(admin, {
    actor_id: actorId,
    action: "usuario_editado",
    target_user_id: input.id,
    before_data: before,
    after_data: { ...after, ...(input.password ? { senha_redefinida: true } : {}) },
  });
  return after;
}

export async function setActive(
  caller: DB,
  admin: DB,
  actorId: string,
  raw: z.input<typeof setActiveSchema>,
) {
  await requireActiveAdmin(caller, actorId);
  const input = setActiveSchema.parse(raw);
  const before = await snapshot(admin, input.id, actorId);
  if (before.active === input.active) return before;
  const msg = checkStatusChange({
    actorId,
    targetId: input.id,
    targetIsActiveAdmin: before.active && before.role === "administrador",
    activeAdminCount: await activeAdminCount(admin),
    nextActive: input.active,
    nextRole: before.role,
  });
  if (msg) throw new AppError(msg);
  if (input.active) {
    const restored = await admin.auth.admin.updateUserById(input.id,{ban_duration:"none"});
    if(restored.error) throw new AppError("Não foi possível liberar o login. A conta continua inativa.");
  }
  const { error } = await admin
    .from("profiles")
    .update({ active: input.active })
    .eq("id", input.id);
  if (error) throw new AppError("Não foi possível alterar o status.");
  const blocked = input.active ? null : await admin.auth.admin.updateUserById(input.id, {ban_duration:BAN}).catch(()=>({error:true}));
  const after = await snapshot(admin, input.id, actorId);
  await audit(admin, {
    actor_id: actorId,
    action: input.active ? "usuario_reativado" : "usuario_desativado",
    target_user_id: input.id,
    before_data: before,
    after_data: after,
  });
  if (blocked?.error) throw new AppError("Conta desativada no painel. Falhou a sincronização do bloqueio na autenticação.");
  return after;
}

export async function listAudit(
  caller: DB,
  admin: DB,
  actorId: string,
  page: number,
  filter?: string,
) {
  // Histórico aberto para toda a equipe: cada um vê o que foi feito no sistema
  // e por quem. Antes era só administrador.
  const { data: ativo } = await caller.rpc("is_active_user", { _user_id: actorId });
  if (ativo !== true) throw new AppError("Conta sem acesso liberado ou desativada.");
  const size = 50;
  const from = Math.max(0, page) * size;
  const query = caller.from("audit_log").select("*", { count: "exact" });
  if (filter === "unassigned") query.is("actor_id", null);
  else if (filter) query.eq("actor_id", filter);
  const [result, directory] = await Promise.all([
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + size - 1),
    caller.rpc("audit_directory" as never),
  ]);
  if (result.error) throw new AppError("Falha ao carregar auditoria.");
  if (directory.error) throw new AppError("Falha ao carregar colaboradores.");
  if (page === 0 && !filter)
    await audit(admin, { actor_id: actorId, action: "auditoria_consultada" });
  const people = (directory.data ?? []) as { id: string; name: string; active: boolean | null }[];
  const names = Object.fromEntries(people.map((p) => [p.id, p.name]));
  return { entries: result.data ?? [], total: result.count ?? 0, pageSize: size, names, people };
}

export async function teamOperation(caller:DB,admin:DB,userId:string,input:import("./team.functions").TeamInput){
 if(["permissions","approve","admin"].includes(input.op)) await requireActiveAdmin(caller,userId);
 const {data,error}=await admin.rpc("team_ops" as never,{uid:userId,p:input} as never);
 if(error) throw new AppError("Confira a permissão, o modelo e os dados do contato. Gere uma nova prévia.");
 return data;
}

export async function staffAccess(
  caller: DB,
  admin: DB,
  actor: string,
  input:
    { op: "block"; ids: string[] } | { op: "password"; id: string; password?: string | undefined },
) {
  await requireActiveAdmin(caller, actor);
  const targets = input.op === "block" ? Array.from(new Set(input.ids)) : [input.id];
  const { error } = await admin.rpc(
    "staff_access" as never,
    { actor, targets, operation: input.op } as never,
  );
  if (error) throw new AppError("Confira os colaboradores e atualize a página.");
  if (input.op === "block") {
    let pending = 0;
    for (const id of targets) {
      try {
        const result = await admin.auth.admin.updateUserById(id, { ban_duration: BAN });
        if (result.error) pending++;
      } catch {
        pending++;
      }
    }
    return { pending };
  }
  const result = await admin.auth.admin.updateUserById(input.id, {
    password: input.password ?? crypto.randomUUID() + "Aa9!",
  });
  if (result.error) throw new AppError("Sessões encerradas. Não foi possível substituir a senha.");
  await audit(admin, {
    actor_id: actor,
    target_user_id: input.id,
    action: "usuario_editado",
    after_data: input.password ? { senha_redefinida: true } : { senha_invalidada: true },
  });
  return { pending: 0 };
}
