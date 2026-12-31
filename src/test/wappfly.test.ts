import { it, vi, expect, afterEach } from "vitest";
import { verifyWappfly } from "@/lib/api/wappfly.server";
import { whatsappConnection } from "@/lib/api/whatsapp.server";
const phone = "554100001111";
const session = { id: 8, phone_jid: phone + ":33@s.whatsapp.net", status: "connected" };
const user = { quota: 50, requests_left: 49, plan: { name: "Free" } };
afterEach(() => {
  vi.unstubAllGlobals();
});
it("confere número e estado com duas leituras manuais", async () => {
  const req = vi.fn(async (url: string) =>
    Response.json(url.endsWith("/me") ? { session, user } : session),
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
it.each(["sent", "queued", "failed", "wrong", "empty", "unknown"])(
  "teste interno %s",
  async (mode) => {
    const caller = { rpc: async () => ({ data: true }) } as never;
    const admin = {
      rpc: async (name: string) => ({
        data:
          name === "carblock_wa_config"
            ? {
                open: true,
                credentials: {
                  CARBLOCK_WAPPFLY_TOKEN: "secret",
                  CARBLOCK_WA_NUMBER: phone,
                  CARBLOCK_WA_TEST_NUMBER: "554199991234",
                },
              }
            : true,
      }),
    } as never;
    const req = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/me"))
        return Response.json({
          session,
          user: { ...user, requests_left: mode === "empty" ? 0 : 49 },
        });
      if (url.endsWith("/status"))
        return Response.json({ ...session, id: mode === "wrong" ? 7 : 8 });
      expect(url).toBe("https://wappfly.com/api/messages/send");
      expect(JSON.parse(String(init.body)).to).toBe("554199991234@s.whatsapp.net");
      if (mode === "queued")
        return Response.json({ queued: true, msg_id: "queued-1" }, { status: 202 });
      if (mode === "failed") return Response.json({ status: "failed" }, { status: 502 });
      if (mode === "unknown") return Response.json({});
      return Response.json({ sent: true, status: "sent", wa_msg_id: "example" });
    });
    vi.stubGlobal("fetch", req);
    const result = whatsappConnection(caller, admin, "id", "test", "1234", "wappfly");
    if (mode === "sent" || mode === "queued")
      expect(await result).toMatchObject({
        accepted: true,
        queued: mode === "queued",
        usage: { left: 49 },
      });
    else await expect(result).rejects.toThrow();
    expect(req).toHaveBeenCalledTimes(mode === "wrong" || mode === "empty" ? 2 : 3);
  },
);
it("guarda o ID da fila sem registrar a mensagem como enviada", async () => {
  const { sendWappflyTest } = await import("@/lib/api/wappfly.server");
  vi.stubGlobal("fetch", async () =>
    Response.json({ queued: true, msg_id: "queued-1" }, { status: 202 }),
  );
  expect(await sendWappflyTest("secret", phone)).toEqual({
    state: "queued",
    reference: "queued-1",
  });
});
