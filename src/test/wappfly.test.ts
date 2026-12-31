import { it, vi, expect, afterEach } from "vitest";
import { verifyWappfly } from "@/lib/api/wappfly.server";
import { whatsappConnection } from "@/lib/api/whatsapp.server";
const phone = "554100001111";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("confere número e estado com duas leituras manuais", async () => {
  const req = vi.fn(async (url: string) =>
    Response.json(url.endsWith("/me") ? { jid: phone + "@s.whatsapp.net" } : { connected: true }),
  );
  vi.stubGlobal("fetch", req);
  await verifyWappfly("secret", phone);
  expect(req).toHaveBeenCalledTimes(2);
});
it("recusa resposta desconhecida sem vazar dados", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ unknown: "private" }));
  await expect(verifyWappfly("token", phone)).rejects.toThrow(/número financeiro/);
});
it("não consulta fora da verificação e bloqueia envio", async () => {
  const req = vi.fn();
  vi.stubGlobal("fetch", req);
  const caller = { rpc: async () => ({ data: true }) } as never;
  const admin = {
    rpc: async () => ({
      data: {
        open: true,
        credentials: {
          CARBLOCK_WA_PROVIDER: "wappfly",
          CARBLOCK_WAPPFLY_TOKEN: "private",
          CARBLOCK_WA_NUMBER: phone,
        },
      },
    }),
  } as never;
  const status = await whatsappConnection(caller, admin, "id", "status");
  expect(status.fly).toBe(true);
  expect(JSON.stringify(status)).not.toContain("private");
  await expect(
    whatsappConnection(caller, admin, "id", "test", undefined, "wappfly"),
  ).rejects.toThrow();
  expect(req).not.toHaveBeenCalled();
});
