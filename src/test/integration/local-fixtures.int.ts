import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
const url = process.env["SUPABASE_URL"];
if (process.env["LOCAL_HOMOLOGACAO"] !== "1" || !url || url.includes("nixzalsoybgnnasddwyw") || !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):54321\/?$/.test(url)) throw new Error("Fixtures: somente Supabase local.");
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const file = process.env["LOCAL_FIXTURE_FILE"];
if (!key || !file) throw new Error("Fixtures locais indisponíveis.");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const fixtures = JSON.parse(readFileSync(file,"utf8")) as {catalogError:string|null; customers:{id:string;active:boolean}[]; chips:Record<string,{id:string|null;error:string|null}>};
describe("Homologação local — dados TESTE", () => {
  it("possui clientes ativos e inativos e catálogo de TESTE", async () => {
    expect(fixtures.catalogError).toBeNull();
    expect(fixtures.customers).toHaveLength(3);
    for(const expected of fixtures.customers) {
      const r=await db.from("customers").select("name,active").eq("id",expected.id).single();
      expect(r.error).toBeNull();
      expect(r.data?.name).toContain("TESTE");
      expect(r.data?.active).toBe(expected.active);
    }
  });
  for(const status of ["aguardando_ativacao","ativo","em_cancelamento","cancelado","reativacao_solicitada","inativo"]) {
    it("possui chip TESTE na situação "+status, async () => {
      const f=fixtures.chips[status];
      expect(f?.error, "A situação deve existir e ser alcançável pelo RPC; não simular sucesso.").toBeNull();
      expect(f?.id).toBeTruthy();
      const r=await db.from("chips").select("status,notes").eq("id",f!.id!).single();
      expect(r.error).toBeNull();
      expect(r.data?.status).toBe(status);
      expect(r.data?.notes).toContain("TESTE");
    });
  }
});
