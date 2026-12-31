import { it, vi, expect, afterEach } from "vitest";
import { evolution } from "@/lib/api/evolution.server";
const settings = {
  CARBLOCK_EVO_URL: "https://evo.example.com",
  CARBLOCK_EVO_KEY: "private",
  CARBLOCK_EVO_INSTANCE: "finance",
};
const phone = "5541999990000";
const log = async () => true;
afterEach(() => {
  vi.unstubAllGlobals();
});
function mock(...responses: unknown[]) {
  const req = vi.fn(async () => Response.json(responses.shift()));
  vi.stubGlobal("fetch", req);
  return req;
}
const open = { instance: { instanceName: "finance", state: "open" } };
const account = { name: "finance", connectionStatus: "open", ownerJid: phone + "@s.whatsapp.net" };
it("QR PNG sem credenciais", async () => {
  const base64 = "data:image/png;base64,iVBORw0KGgoABC";
  mock({ instance: { instanceName: "finance", state: "close" } }, { base64, code: "private" });
  expect(await evolution(settings, "connect", phone, undefined, log)).toEqual({
    qr: base64,
    accepted: false,
    number: "",
  });
});
it("bloqueia número divergente antes de enviar", async () => {
  const req = mock(open, [account]);
  await expect(evolution(settings, "test", "5541999990001", phone, log)).rejects.toThrow();
  expect(req).toHaveBeenCalledTimes(2);
});
it("não envia sem reserva", async () => {
  const req = mock(open, [account]);
  await expect(
    evolution(settings, "test", phone, "5541999990001", async () => false),
  ).rejects.toThrow();
  expect(req).toHaveBeenCalledTimes(2);
});
it("teste interno confirmado", async () => {
  mock(open, [account], { key: { fromMe: true, id: "abc" } });
  expect((await evolution(settings, "test", phone, "5541999990001", log)).accepted).toBe(true);
});
