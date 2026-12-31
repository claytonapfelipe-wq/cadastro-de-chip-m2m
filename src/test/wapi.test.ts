import { it, vi, expect } from "vitest";
import { whatsappConnection } from "@/lib/api/whatsapp.server";
const caller = { rpc: async () => ({ data: true }) } as never;
function setup(result: object) {
  const rpc = vi.fn(async (name: string) => ({
    data:
      name === "wa_config_v2"
        ? {
            open: false,
            personal: true,
            credentials: {
              CARBLOCK_WA_PROVIDER: "wapi",
              CARBLOCK_WAPI_TOKEN: "configured",
              CARBLOCK_WAPI_INSTANCE: "configured",
              CARBLOCK_WA_NUMBER: "554100001111",
              CARBLOCK_WA_TEST_NUMBER: "554199991234",
            },
          }
        : result,
  }));
  return {
    rpc,
    run: (op: "status" | "test" | "verify" | "connect", expected?: string) =>
      whatsappConnection(caller, { rpc } as never, "actor", op, expected, "wapi"),
  };
}
it("não retorna credenciais e confere o número W-API", async () => {
  const { run } = setup({ state: "verified", number: "+554100001111" });
  expect(JSON.stringify(await run("status"))).not.toContain("configured");
  expect(await run("verify")).toMatchObject({ number: "+554100001111", personal: true });
});
it("bloqueia quando o destino mudou", async () => {
  const { run, rpc } = setup({ state: "accepted" });
  await expect(run("test", "0000")).rejects.toThrow();
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("aceite de teste sem reenviar", async () => {
  const { run, rpc } = setup({ state: "accepted" });
  expect((await run("test", "1234")).accepted).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(2);
});
it("não revela respostas externas nem mostra QR remoto", async () => {
  await expect(setup({ state: "qr", qr: "https://example.org" }).run("connect")).rejects.toThrow();
  await expect(setup({ state: "mismatch" }).run("verify")).rejects.toThrow(/financeiro/);
});
