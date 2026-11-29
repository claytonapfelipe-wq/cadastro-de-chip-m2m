// Etapa 2: testes reais de acesso a fornecedores/operadoras. Somente caminhos que NÃO gravam
// fornecedores (o banco proíbe exclusão física; não deixamos cadastros fictícios). Os caminhos de
// sucesso (CRUD, vínculos, auditoria) são testados em transação revertida: supabase/tests/etapa2.sql.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import * as core from "@/lib/api/core.server";
import * as sup from "@/lib/api/suppliers.server";

const URL = process.env["SUPABASE_URL"]!;
const PUB = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const SRK = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
type DB = SupabaseClient<Database>;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin: DB = createClient<Database>(URL, SRK, opts);
const anon = (): DB => createClient<Database>(URL, PUB, opts);
const asUser = (t: string): DB =>
  createClient<Database>(URL, PUB, {
    ...opts,
    global: { headers: { Authorization: `Bearer ${t}` } },
  });

const tag = Math.random().toString(36).slice(2, 8);
const ip = `test2-${tag}`;
const created: string[] = [];
type Acc = { id: string; username: string; token: string; db: DB };

async function makeUser(name: string, role: "administrador" | "colaborador"): Promise<Acc> {
  const username = `t_${tag}_${name}`;
  const email = `${username}@example.com`;
  const password = `T${crypto.randomUUID()}!`;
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
  return { id: data.user.id, username, token: t.access_token, db: asUser(t.access_token) };
}

let C: Acc, I: Acc;
let anySupplier: string | null = null;
beforeAll(async () => {
  C = await makeUser("colab", "colaborador");
  I = await makeUser("inativo", "colaborador");
  await admin.from("profiles").update({ active: false }).eq("id", I.id);
  const { data } = await admin.from("suppliers").select("id").limit(1);
  anySupplier = data?.[0]?.id ?? null;
});
afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
  const keys = [];
  for (const v of [`ip:${ip}`, `id:${C?.username}`, `id:${I?.username}`]) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
    keys.push(Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(""));
  }
  await admin.from("login_attempts").delete().in("key_hash", keys);
});

describe("anônimo", () => {
  it("não lê fornecedores, operadoras nem vínculos", async () => {
    for (const t of ["suppliers", "carriers", "supplier_carriers"] as const) {
      const r = await anon().from(t).select("*");
      expect(r.data ?? []).toHaveLength(0);
    }
  });
  it("não executa as rotinas de gravação", async () => {
    const a = await anon().rpc("create_carrier", { p_name: `X ${tag}` });
    expect(a.error).not.toBeNull();
    const b = await anon().rpc("set_supplier_active", {
      p_id: crypto.randomUUID(),
      p_active: false,
    });
    expect(b.error).not.toBeNull();
  });
});

describe("colaborador ativo", () => {
  it("lê o catálogo inicial de operadoras", async () => {
    const { carriers } = await sup.listSuppliers(C.db, C.id);
    const names = carriers.map((c) => c.name);
    for (const n of [
      "Vivo",
      "Claro",
      "Tim",
      "Algar Multi",
      "Algar Vivo",
      "Algar Tim",
      "Emnify Multi",
      "Emnify Claro",
      "Arqia Dual C",
      "Arqia Connect",
    ])
      expect(names).toContain(n);
  });
  it("não grava direto nas tabelas (só pelas rotinas controladas)", async () => {
    const i = await C.db.from("suppliers").insert({ company_name: `X ${tag}` });
    expect(i.error).not.toBeNull();
    const c = await C.db.from("carriers").insert({ name: `X ${tag}` });
    expect(c.error).not.toBeNull();
    const d = await C.db.from("carriers").delete().eq("name", "Vivo").select();
    expect(d.data ?? []).toHaveLength(0);
    const { count } = await admin
      .from("carriers")
      .select("id", { count: "exact", head: true })
      .eq("name", "Vivo");
    expect(count).toBe(1);
  });
  it("não grava auditoria forjada", async () => {
    const r = await C.db
      .from("audit_log")
      .insert({ action: "fornecedor_criado", actor_id: crypto.randomUUID() });
    expect(r.error).not.toBeNull();
  });
  it("recusa operadora duplicada ignorando maiúsculas e espaços", async () => {
    await expect(sup.createCarrier(C.db, C.id, { name: "  vIVo " })).rejects.toThrow(/Já existe/);
    await expect(sup.createCarrier(C.db, C.id, { name: "algar    TIM" })).rejects.toThrow(
      /Já existe/,
    );
  });
  it("recusa e-mail inválido mesmo chamando o banco diretamente", async () => {
    const r = await C.db.rpc("save_supplier", {
      p_id: null as never,
      p_company_name: `X ${tag}`,
      p_contact_name: null as never,
      p_phone: null as never,
      p_email: "invalido",
      p_notes: null as never,
      p_carrier_ids: [],
    });
    expect(r.error?.message).toMatch(/E-mail inválido/);
  });
  it("recusa empresa sem nome e operadora inexistente", async () => {
    await expect(sup.saveSupplier(C.db, C.id, { company_name: " " })).rejects.toThrow();
    const r = await C.db.rpc("save_supplier", {
      p_id: null as never,
      p_company_name: `X ${tag}`,
      p_contact_name: null as never,
      p_phone: null as never,
      p_email: null as never,
      p_notes: null as never,
      p_carrier_ids: [crypto.randomUUID()],
    });
    expect(r.error?.message).toMatch(/Operadora inválida/);
    const { count } = await admin
      .from("suppliers")
      .select("id", { count: "exact", head: true })
      .eq("company_name", `X ${tag}`);
    expect(count).toBe(0);
  });
});

describe("usuário inativo", () => {
  it("não lê e não grava", async () => {
    await expect(sup.listSuppliers(I.db, I.id)).rejects.toThrow(/usuários ativos/);
    const r = await I.db.from("carriers").select("id");
    expect(r.data ?? []).toHaveLength(0);
    const w = await I.db.rpc("create_carrier", { p_name: `X ${tag}` });
    expect(w.error).not.toBeNull();
    if (anySupplier) {
      const s = await I.db.rpc("set_supplier_active", { p_id: anySupplier, p_active: false });
      expect(s.error).not.toBeNull();
    }
  });
});

describe("exclusão física", () => {
  it("é bloqueada até para o servidor", async () => {
    const { data: v } = await admin.from("carriers").select("id").eq("name", "Vivo").single();
    const r = await admin.from("carriers").delete().eq("id", v!.id);
    expect(r.error?.message).toMatch(/Exclusao fisica/);
  });
});
