import { handle } from "../functions/reminder-push/index.ts";
const request = (ticket: string) =>
  new Request("https://local.invalid", { method: "POST", body: JSON.stringify({ ticket }) });
const valid = "00000000-0000-4000-8000-000000000001";
const env = (key: string) =>
  key === "SUPABASE_URL"
    ? "https://local.invalid"
    : key === "SUPABASE_SERVICE_ROLE_KEY"
      ? "test"
      : undefined;
Deno.test("tickets inválidos não chegam ao Firebase", async () => {
  let calls = 0;
  const mock: typeof fetch = async (input) => {
    if (!String(input).endsWith("consume_reminder_tick")) throw Error("rota");
    calls++;
    return Response.json(false);
  };
  for (const ticket of ["inválido", valid]) {
    if ((await handle(request(ticket), env, mock)).status !== 403) throw Error("ticket");
  }
  if (calls !== 1) throw Error("chamadas");
});
Deno.test("envio simulado respeita o destino e não devolve o token", async () => {
  const keys = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const encoded = btoa(
    String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey))),
  );
  let sent = 0;
  const mock: typeof fetch = async (input, init) => {
    const path = String(input);
    if (path.endsWith("consume_reminder_tick")) return Response.json(true);
    if (path.endsWith("firebase_service_account"))
      return Response.json(
        btoa(
          JSON.stringify({
            project_id: "test",
            client_email: "test@example.invalid",
            private_key: "-----BEGIN PRIVATE KEY-----" + encoded + "-----END PRIVATE KEY-----",
          }),
        ),
      );
    if (path.endsWith("/token")) return Response.json({ access_token: "mock" });
    if (path.endsWith("claim_reminder_push"))
      return Response.json([
        { destination: "/agenda", device_token: "privateDevice" },
        { destination: "/reativacao", device_token: "teamDevice" },
      ]);
    const msg = JSON.parse(String(init?.body)).message;
    if (msg.data.url === "/reativacao") {
      if (msg.token !== "teamDevice" || msg.notification.body !== "Reativação pendente. Confira se a linha já está ativa.")
        throw Error("reativação");
      sent++;
      return Response.json({});
    }
    if (
      msg.data.url !== "/agenda" ||
      msg.token !== "privateDevice" ||
      msg.notification.body !== "Confira sua agenda."
    )
      throw Error("destino");
    sent++;
    return Response.json({});
  };
  const res = await handle(request(valid), env, mock, () => new Date("2026-12-28T12:00:00Z"));
  if (res.status !== 200 || sent !== 2 || (await res.text()).includes("privateDevice"))
    throw Error("entrega");
});
