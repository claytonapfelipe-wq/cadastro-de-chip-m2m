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

describe("Vínculos internos reversíveis", () => {
  it("vincula, transfere e desvincula sem motivo em todas as situações já operacionais", async () => {
    const pub = process.env["SUPABASE_PUBLISHABLE_KEY"];
    const email = process.env["LOCAL_TEST_COLAB_EMAIL"];
    const password = process.env["LOCAL_TEST_COLAB_PASSWORD"];
    if (!pub || !email || !password) throw new Error("Sessão local indisponível.");
    const caller = createClient(url!, pub, {auth:{persistSession:false,autoRefreshToken:false}});
    const auth = await caller.auth.signInWithPassword({email,password});
    expect(auth.error).toBeNull();
    const a = fixtures.customers[0]!.id, b = fixtures.customers[1]!.id;
    for (const status of ["aguardando_ativacao","ativo","em_cancelamento","cancelado","reativacao_solicitada","inativo"]) {
      const id = fixtures.chips[status]!.id!;
      expect(id).toBeTruthy();
      const before = await caller.from("chips").select("revision,client_id,status,vehicle_model,vehicle_plate").eq("id",id).single();
      expect(before.error).toBeNull();
      expect(before.data?.client_id).toBeNull();
      for (const customer of [a,b,null]) {
        const row = await caller.from("chips").select("revision,client_id").eq("id",id).single();
        expect(row.error).toBeNull();
        const result = await caller.rpc("change_chip_holder",{p_chip:id,p_revision:row.data!.revision,p_expected_customer:row.data!.client_id,p_customer:customer,p_reason:null});
        expect(result.error, "Movimentação na situação "+status).toBeNull();
        const after = await caller.from("chips").select("client_id,status,vehicle_model,vehicle_plate").eq("id",id).single();
        expect(after.error).toBeNull();
        expect(after.data).toMatchObject({client_id:customer,status,vehicle_model:before.data!.vehicle_model,vehicle_plate:before.data!.vehicle_plate});
      }
    }
  });
});

it("inativação registra situação, colaborador e data no histórico",async()=>{
 const id=fixtures.chips["inativo"]!.id!;
 const r=await db.from("chip_history").select("action,previous_status,new_status,actor_id,actor_name,created_at").eq("chip_id",id).eq("action","chip_inativado").single();
 expect(r.error).toBeNull();
 expect(r.data).toMatchObject({previous_status:"aguardando_ativacao",new_status:"inativo"});
 expect(r.data?.actor_id).toBeTruthy();expect(r.data?.actor_name).toBeTruthy();expect(r.data?.created_at).toBeTruthy();
});
