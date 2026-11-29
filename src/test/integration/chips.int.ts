import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { listChips, chipOptions, saveChip, actOnChip, chipHistory } from "@/lib/api/chips.server";

type DB = SupabaseClient<Database>;
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const service = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !key || !service) throw new Error("Credenciais de teste indisponíveis.");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient<Database>(url, service, opts);
const anonymous = createClient<Database>(url, key, opts);
let active: { id: string; db: DB };
let inactive: { id: string; db: DB };
const created: string[] = [];
const marker = crypto.randomUUID().slice(0, 8);
async function account(enabled: boolean) {
  const email = `etapa3_${marker}_${enabled}@example.com`;
  const password = `${crypto.randomUUID()}!`;
  const r = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (r.error || !r.data.user) throw new Error("Falha ao criar colaborador temporário.");
  const id = r.data.user.id;
  created.push(id);
  const p = await admin
    .from("profiles")
    .insert({
      id,
      email,
      username: `etapa3_${marker}_${enabled}`,
      full_name: "Colaborador temporário",
      active: enabled,
    });
  const role = await admin.from("user_roles").insert({ user_id: id, role: "colaborador" });
  if (p.error || role.error) throw new Error("Falha no perfil de teste.");
  const auth = createClient<Database>(url as string, key as string, opts);
  const login = await auth.auth.signInWithPassword({ email, password });
  if (login.error || !login.data.session)
    throw new Error("Falha ao autenticar colaborador temporário.");
  const db = createClient<Database>(url as string, key as string, {
    ...opts,
    global: { headers: { Authorization: `Bearer ${login.data.session.access_token}` } },
  });
  return { id, db };
}
beforeAll(async () => {
  active = await account(true);
  inactive = await account(false);
});
afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});
describe("Chips M2M — acesso real sem persistir dados de negócio", () => {
  it("anônimo não lê chips nem histórico", async () => {
    for (const table of ["chips", "chip_history"] as const) {
      const r = await anonymous.from(table).select("id").limit(1);
      expect(r.data ?? []).toHaveLength(0);
    }
  });
  it("anônimo não chama gravação ou transição", async () => {
    expect((await anonymous.rpc("save_chip", { p_data: {} })).error).not.toBeNull();
    expect(
      (
        await anonymous.rpc("chip_action", {
          p_id: crypto.randomUUID(),
          p_revision: 1,
          p_action: "chip_cancelado",
        })
      ).error,
    ).not.toBeNull();
  });
  it("colaborador ativo consulta chips, catálogo e histórico individual", async () => {
    const result = await listChips(active.db, active.id, {});
    expect(result.pageSize).toBe(25);
    expect(result.alertDays).toBe(7);
    expect((await chipOptions(active.db, active.id)).carriers.some((c) => c.name === "Vivo")).toBe(
      true,
    );
    expect((await chipHistory(active.db, active.id, crypto.randomUUID(), 0)).entries).toEqual([]);
  });
  it("colaborador não tem escrita direta nem auditoria global", async () => {
    const insert = await active.db
      .from("chips")
      .insert({
        iccid: "000",
        supplier_id: crypto.randomUUID(),
        carrier_id: crypto.randomUUID(),
        purchase_date: "2026-01-01",
        created_by: active.id,
        updated_by: active.id,
      });
    expect(insert.error).not.toBeNull();
    expect((await active.db.from("audit_log").select("id").limit(1)).data ?? []).toHaveLength(0);
    const forge = await active.db
      .from("chip_history")
      .insert({
        chip_id: crypto.randomUUID(),
        action: "chip_criado",
        actor_id: active.id,
        actor_name: "Forjado",
        new_status: "ativo",
        after_data: {},
      });
    expect(forge.error).not.toBeNull();
  });
  it("perfil inativo não lê nem opera mesmo com token válido", async () => {
    for (const table of ["chips", "chip_history"] as const)
      expect((await inactive.db.from(table).select("id").limit(1)).data ?? []).toHaveLength(0);
    await expect(listChips(inactive.db, inactive.id, {})).rejects.toThrow(/ativos/);
    expect((await inactive.db.rpc("save_chip", { p_data: {} })).error?.code).toBe("42501");
    expect(
      (
        await inactive.db.rpc("chip_action", {
          p_id: crypto.randomUUID(),
          p_revision: 1,
          p_action: "chip_ativado",
        })
      ).error?.code,
    ).toBe("42501");
  });
  it("banco recusa status, autor e datas de eventos na edição genérica", async () => {
    for (const extra of [
      { status: "ativo" },
      { actor_id: active.id },
      { activation_date: "2026-01-02" },
      { client_id: crypto.randomUUID() },
    ])
      expect((await active.db.rpc("save_chip", { p_data: extra })).error?.code).toBe("22023");
  });
  it("valida ICCID texto e fornecedor-operadora sem criar chip", async () => {
    await expect(
      saveChip(active.db, active.id, {
        form: {
          iccid: "",
          supplier_id: crypto.randomUUID(),
          carrier_id: crypto.randomUUID(),
          purchase_date: "2026-01-01",
        },
      }),
    ).rejects.toThrow();
    const result = await active.db.rpc("save_chip", {
      p_data: {
        iccid: "000123456789",
        supplier_id: crypto.randomUUID(),
        carrier_id: crypto.randomUUID(),
        purchase_date: "2026-01-01",
      },
    });
    expect(result.error?.message).toMatch(/vínculo válido/);
  });
  it("não promove chip inexistente por ação", async () => {
    await expect(
      actOnChip(active.db, active.id, {
        id: crypto.randomUUID(),
        revision: 1,
        action: "chip_cancelado",
      }),
    ).rejects.toThrow(/não encontrado/);
  });
  it("funções internas de trigger não são públicas", async () => {
    const r = await active.db.rpc("validate_chip" as never, {} as never);
    expect(r.error).not.toBeNull();
  });
});
