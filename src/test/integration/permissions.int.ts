import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import * as core from "@/lib/api/core.server";

const URL = process.env["SUPABASE_URL"]!;
const PUB = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const SRK = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
type DB = SupabaseClient<Database>;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin: DB = createClient<Database>(URL, SRK, opts);
const anon = (): DB => createClient<Database>(URL, PUB, opts);
const asUser = (token: string): DB =>
  createClient<Database>(URL, PUB, {
    ...opts,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

const tag = Math.random().toString(36).slice(2, 8);
const pwd = () => `T${crypto.randomUUID()}!`;
const ip = `test-${tag}`;
const created: string[] = [];
type Acc = { id: string; username: string; email: string; password: string; token: string };

async function makeUser(name: string, role: "administrador" | "colaborador"): Promise<Acc> {
  const username = `t_${tag}_${name}`;
  const email = `${username}@example.com`;
  const password = pwd();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error;
  created.push(data.user.id);
  await admin
    .from("profiles")
    .insert({ id: data.user.id, username, full_name: `Teste ${name}`, email });
  await admin.from("user_roles").insert({ user_id: data.user.id, role });
  const t = await core.login(admin, anon(), { identifier: username, password }, ip);
  return { id: data.user.id, username, email, password, token: t.access_token };
}

let A: Acc, C: Acc, D: Acc;

beforeAll(async () => {
  A = await makeUser("adm", "administrador");
  C = await makeUser("colab", "colaborador");
  D = await makeUser("colab2", "colaborador");
});

afterAll(async () => {
  // Desfaz: remove contas temporárias (perfis/papéis caem em cascata). A auditoria é permanente por design.
  for (const id of created) await admin.auth.admin.deleteUser(id);
  const keys = [];
  for (const v of [
    `ip:${ip}`,
    ...[A, C, D].filter(Boolean).map((u) => `id:${u.username}`),
    `id:t_${tag}_naoexiste`,
  ]) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
    keys.push(Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(""));
  }
  await admin.from("login_attempts").delete().in("key_hash", keys);
});

describe("acesso não autenticado", () => {
  it("não lê perfis, papéis nem auditoria", async () => {
    const c = anon();
    const p = await c.from("profiles").select("id");
    expect(p.data ?? []).toHaveLength(0);
    const a = await c.from("audit_log").select("id");
    expect(a.data ?? []).toHaveLength(0);
    const r = await c.from("user_roles").select("id");
    expect(r.data ?? []).toHaveLength(0);
  });
  it("não executa funções de verificação de papel", async () => {
    const { error } = await anon().rpc("is_active_admin", { _user_id: A.id });
    expect(error).not.toBeNull();
  });
  it("cadastro público não gera acesso (conta sem perfil é bloqueada)", async () => {
    const email = `t_${tag}_signup@example.com`;
    const password = pwd();
    const { data } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (data.user) created.push(data.user.id);
    await expect(core.login(admin, anon(), { identifier: email, password }, ip)).rejects.toThrow(
      /sem acesso/,
    );
  });
});

describe("login", () => {
  it("aceita usuário e e-mail", async () => {
    await expect(
      core.login(admin, anon(), { identifier: A.username, password: A.password }, ip),
    ).resolves.toHaveProperty("access_token");
    await expect(
      core.login(admin, anon(), { identifier: A.email.toUpperCase(), password: A.password }, ip),
    ).resolves.toHaveProperty("access_token");
  });
  it("erro genérico para senha errada e usuário inexistente", async () => {
    await expect(
      core.login(admin, anon(), { identifier: C.username, password: "errada123" }, ip),
    ).rejects.toThrow(core.GENERIC_LOGIN_ERROR);
    await expect(
      core.login(admin, anon(), { identifier: `t_${tag}_naoexiste`, password: "x" }, ip),
    ).rejects.toThrow(core.GENERIC_LOGIN_ERROR);
  });
  it("bloqueia após 5 falhas mesmo com a senha certa", async () => {
    for (let i = 0; i < 4; i++)
      await expect(
        core.login(admin, anon(), { identifier: C.username, password: "errada123" }, ip),
      ).rejects.toThrow();
    await expect(
      core.login(admin, anon(), { identifier: C.username, password: C.password }, ip),
    ).rejects.toThrow(/Muitas tentativas/);
  });
});

describe("colaborador: tentativas de escalada", () => {
  it("vê somente o próprio perfil", async () => {
    const { data } = await asUser(C.token).from("profiles").select("id");
    expect(data?.map((r) => r.id)).toEqual([C.id]);
  });
  it("não altera o próprio papel nem cria papel de administrador", async () => {
    const c = asUser(C.token);
    const u = await c
      .from("user_roles")
      .update({ role: "administrador" })
      .eq("user_id", C.id)
      .select();
    expect(u.error).not.toBeNull();
    const i = await c.from("user_roles").insert({ user_id: C.id, role: "administrador" });
    expect(i.error).not.toBeNull();
    const { data } = await admin.from("user_roles").select("role").eq("user_id", C.id).single();
    expect(data?.role).toBe("colaborador");
  });
  it("não altera perfis nem apaga registros", async () => {
    const c = asUser(C.token);
    expect(
      (await c.from("profiles").update({ active: true, full_name: "x" }).eq("id", D.id).select())
        .error,
    ).not.toBeNull();
    expect((await c.from("profiles").delete().eq("id", D.id).select()).error).not.toBeNull();
  });
  it("não lê nem grava auditoria", async () => {
    const c = asUser(C.token);
    expect((await c.from("audit_log").select("id")).data ?? []).toHaveLength(0);
    expect((await c.from("audit_log").insert({ action: "falso" })).error).not.toBeNull();
  });
  it("não usa as funções administrativas do servidor", async () => {
    const c = asUser(C.token);
    await expect(core.listUsers(c, admin, C.id)).rejects.toThrow(/administradores/);
    await expect(
      core.createUser(c, admin, C.id, {
        username: `t_${tag}_x`,
        full_name: "X Y",
        email: `t_${tag}_x@example.com`,
        role: "administrador",
        password: pwd(),
      }),
    ).rejects.toThrow(/administradores/);
    await expect(core.setActive(c, admin, C.id, { id: D.id, active: false })).rejects.toThrow(
      /administradores/,
    );
    await expect(core.listAudit(c, admin, C.id, 0)).rejects.toThrow(/administradores/);
  });
});

describe("administrador", () => {
  it("cria, edita, desativa e reativa colaborador com auditoria", async () => {
    const a = asUser(A.token);
    const password = pwd();
    const u = await core.createUser(a, admin, A.id, {
      username: `t_${tag}_novo`,
      full_name: "Novo Teste",
      email: `t_${tag}_novo@example.com`,
      role: "colaborador",
      password,
    });
    created.push(u.id);
    const ed = await core.updateUser(a, admin, A.id, {
      id: u.id,
      username: u.username,
      full_name: "Novo Editado",
      email: u.email,
      role: "colaborador",
    });
    expect(ed.full_name).toBe("Novo Editado");
    const t = await core.login(admin, anon(), { identifier: u.username, password }, ip);
    await core.setActive(a, admin, A.id, { id: u.id, active: false });
    await expect(
      core.login(admin, anon(), { identifier: u.username, password }, ip),
    ).rejects.toThrow();
    // token emitido antes da desativação não dá mais acesso ao perfil
    await expect(core.getMe(asUser(t.access_token), u.id)).rejects.toThrow();
    await core.setActive(a, admin, A.id, { id: u.id, active: true });
    await expect(
      core.login(admin, anon(), { identifier: u.username, password }, ip),
    ).resolves.toHaveProperty("access_token");
    const { data: log } = await a
      .from("audit_log")
      .select("action, actor_id, after_data")
      .eq("target_user_id", u.id)
      .order("id");
    expect(log?.map((l) => l.action)).toEqual([
      "usuario_criado",
      "usuario_editado",
      "usuario_desativado",
      "usuario_reativado",
    ]);
    expect(log?.every((l) => l.actor_id === A.id)).toBe(true);
    expect(JSON.stringify(log)).not.toContain(password);
  });
  it("não pode se desativar nem remover o próprio perfil de administrador", async () => {
    const a = asUser(A.token);
    await expect(core.setActive(a, admin, A.id, { id: A.id, active: false })).rejects.toThrow(
      /própria conta/,
    );
    await expect(
      core.updateUser(a, admin, A.id, {
        id: A.id,
        username: A.username,
        full_name: "Teste adm",
        email: A.email,
        role: "colaborador",
      }),
    ).rejects.toThrow(/próprio perfil/);
  });
  it("banco impede ficar sem administrador ativo", async () => {
    const { count } = await admin
      .from("user_roles")
      .select("id", { count: "exact", head: true })
      .eq("role", "administrador");
    if ((count ?? 0) === 1) {
      const r = await admin.from("profiles").update({ active: false }).eq("id", A.id);
      expect(r.error?.message).toMatch(/sem administrador ativo/);
    }
  });
});

describe("auditoria append-only", () => {
  it("nem o servidor consegue alterar ou apagar", async () => {
    const { data } = await admin.from("audit_log").select("id").limit(1).single();
    expect(
      (await admin.from("audit_log").update({ action: "x" }).eq("id", data!.id)).error,
    ).not.toBeNull();
    expect((await admin.from("audit_log").delete().eq("id", data!.id)).error).not.toBeNull();
  });
});
