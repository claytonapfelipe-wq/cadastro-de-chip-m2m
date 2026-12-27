import { expect, it, vi } from "vitest";
import { handle } from "../../supabase/functions/reminder-push/handle";
import { fcmFailure } from "../lib/fcm-error";

vi.mock("../lib/fcm-token", () => ({ contaValida: () => true, jwtDaConta: async () => "mock" }));
const failure = (errorCode: string) => ({
  error: {
    details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }],
  },
});

it("preserva registros quando a resposta não confirma a baixa", () => {
  expect(fcmFailure(404, { error: { status: "NOT_FOUND" } })).toBe("HTTP_404");
  expect(fcmFailure(503, failure("UNREGISTERED"))).toBe("HTTP_503");
  expect(fcmFailure(400, failure("INVALID_ARGUMENT"))).toBe("INVALID_ARGUMENT");
  expect(fcmFailure(404, null)).toBe("HTTP_404");
});

async function batch(expired: boolean, cleanupFails = false) {
  const jobs = Array.from({ length: 7 }, (_, i) => ({
    destination: "/tarefas",
    device_token: "private-" + i,
  }));
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json(true))
    .mockResolvedValueOnce(Response.json({ access_token: "mock" }))
    .mockResolvedValueOnce(Response.json(jobs))
    .mockResolvedValueOnce(
      expired
        ? Response.json(failure("UNREGISTERED"), { status: 404 })
        : new Response("private-error", { status: 503 }),
    );
  for (let i = 1; i < 7; i++) send.mockResolvedValueOnce(Response.json({ name: "accepted" }));
  send.mockResolvedValueOnce(Response.json(1, { status: cleanupFails ? 500 : 200 }));
  const req = new Request("https://example.invalid", {
    method: "POST",
    body: JSON.stringify({ ticket: "00000000-0000-4000-8000-000000000001" }),
  });
  const res = await handle(
    req,
    (k) => (k === "FIREBASE_SERVICE_ACCOUNT_B64" ? btoa('{"project_id":"test"}') : "mock"),
    send,
    () => new Date("2026-12-28T12:00:00Z"),
  );
  expect(res.status).toBe(502);
  const body = await res.json();
  expect(JSON.stringify(body)).not.toContain("private-");
  return { body, send };
}
it("isola uma baixa em sete envios sem repetir os outros seis", async () => {
  const { body, send } = await batch(true);
  expect(body).toEqual({
    reservados: 7,
    falhas: 1,
    motivos: { UNREGISTERED: 1 },
    desativados: 1,
    erroLimpeza: false,
  });
  expect(send).toHaveBeenCalledTimes(11);
  expect(send.mock.calls[10]![0]).toMatch(/retire_unregistered_push$/);
  expect(JSON.parse(send.mock.calls[10]![1].body)).toEqual({ p_tokens: ["private-0"] });
});
it("não desativa por indisponibilidade temporária", async () => {
  const { body, send } = await batch(false);
  expect(body.motivos).toEqual({ HTTP_503: 1 });
  expect(send).toHaveBeenCalledTimes(10);
});
it("mantém o diagnóstico se a baixa falhar", async () => {
  expect((await batch(true, true)).body).toMatchObject({
    falhas: 1,
    desativados: 0,
    erroLimpeza: true,
  });
});
