import { afterEach, expect, it, vi } from "vitest";
import { enviarFcm } from "@/lib/api/push.server";

vi.mock("@/lib/fcm-token", () => ({ contaValida: () => true, jwtDaConta: async () => "test" }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("mantém o destino interno do aviso sem passar uma URL relativa ao Firebase", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-12-28T12:00:00Z"));
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "fake" }))
    .mockResolvedValueOnce(Response.json({ name: "accepted" }));
  vi.stubGlobal("fetch", send);
  await enviarFcm(
    { project_id: "test", private_key: "mock", client_email: "test@example.invalid" },
    ["mock"],
    "Teste",
    "Aviso",
    { url: "/tarefas" },
    "/tarefas",
  );
  const { message } = JSON.parse(send.mock.calls[1]![1].body);
  expect(message.data.url).toBe("/tarefas");
  expect(message.webpush).not.toHaveProperty("fcm_options");
});
