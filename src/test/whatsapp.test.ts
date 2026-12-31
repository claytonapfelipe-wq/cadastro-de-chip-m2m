import { it, expect, afterEach, vi } from "vitest";
import { whatsappConnection } from "@/lib/api/whatsapp.server";

function setup(active = true, open = true, reserve = true) {
  const rpc = vi.fn(async (name: string) => ({
    data:
      name === "carblock_wa_config"
        ? {
            open,
            credentials: {
              CARBLOCK_ZERNIO_KEY: "private-value",
              CARBLOCK_ZERNIO_PROFILE: "123456789012345678901234",
              CARBLOCK_WA_NUMBER: "554100001111",
              CARBLOCK_WA_TEST_NUMBER: "5541900002222",
            },
          }
        : reserve,
  }));
  const caller = { rpc: vi.fn(async () => ({ data: active })) };
  const request = vi.fn(async (_url: string, opts: RequestInit) =>
    Response.json(
      opts.method === "POST"
        ? { messageId: "accepted" }
        : _url.includes("/accounts?")
          ? {
              accounts: [
                {
                  _id: "abc",
                  profileId: "123456789012345678901234",
                  platform: "whatsapp",
                  isActive: true,
                },
              ],
            }
          : { phone: { display_phone_number: "+55 41 0000-1111", status: "CONNECTED" } },
    ),
  );
  vi.stubGlobal("fetch", request);
  const call = (op: "connect" | "status" | "test" | "verify", suffix = "2222") =>
    whatsappConnection(caller as never, { rpc } as never, "admin", op, suffix);
  return { request, rpc, call };
}
afterEach(() => vi.unstubAllGlobals());
it("exige administrador antes de ler o Vault", async () => {
  const { call, rpc } = setup(false);
  await expect(call("status")).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it("não devolve token nem destino completo e não envia ao verificar", async () => {
  const { call, request } = setup();
  const status = JSON.stringify(await call("status"));
  expect(status).not.toContain("private-value");
  expect(status).not.toContain("5541900002222");
  expect(request).not.toHaveBeenCalled();
  expect((await call("verify")).accepted).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
});
it.each([
  [false, true, "2222"],
  [true, false, "2222"],
  [true, true, "9999"],
] as const)("respeita calendário, reserva e destino %s %s %s", async (open, reserve, suffix) => {
  const { call, request } = setup(true, open, reserve);
  await expect(call("test", suffix)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});
it("rejeita token inválido sem expor a resposta da Meta", async () => {
  const { call, request } = setup();
  request.mockResolvedValueOnce(new Response("private-value", { status: 401 }));
  await expect(call("test")).rejects.toThrow("A Zernio não confirmou");
  expect(request).toHaveBeenCalledTimes(1);
});
it("envia somente o modelo interno e registra a aceitação", async () => {
  const { call, request, rpc } = setup();
  expect((await call("test")).accepted).toBe(true);
  expect(JSON.parse(String(request.mock.calls[2]?.[1].body))).toMatchObject({
    to: "+5541900002222",
    template: { name: "hello_world" },
  });
  expect(rpc).toHaveBeenLastCalledWith(
    "carblock_wa_log",
    expect.objectContaining({ event_name: "test_accepted" }),
  );
});

it("pede coexistência no número autorizado sem revelar a chave", async () => {
  const { call, request } = setup();
  request.mockResolvedValueOnce(Response.json({ authUrl: "https://zernio.com/connect" }));
  expect((await call("connect")).authUrl).toBe("https://zernio.com/connect");
  const params = new URL(request.mock.calls[0]![0]).searchParams;
  expect(params.get("onboarding")).toBe("business_app");
  expect(params.get("expectedPhoneNumber")).toBe("+554100001111");
  expect(params.get("signup")).toBe("hosted");
});
it("recusa redirecionamento fora da Zernio", async () => {
  const { call, request } = setup();
  request.mockResolvedValueOnce(Response.json({ authUrl: "https://example.org/" }));
  await expect(call("connect")).rejects.toThrow("autorização");
});
