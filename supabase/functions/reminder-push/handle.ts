import { notificationTTL } from "../../../src/lib/notification-hours.ts";
import { fcmFailure } from "../../../src/lib/fcm-error.ts";
import { contaValida, jwtDaConta } from "../../../src/lib/fcm-token.ts";

class DeliveryError extends Error {}
type Job = { destination: string; device_token: string };
const reply = (status: number, body: object = {}) => Response.json(body, { status });
export async function handle(
  req: Request,
  env: (key: string) => string | undefined,
  send = fetch,
  clock = () => new Date(),
) {
  if (req.method !== "POST") return reply(405);
  const body = await req.json().catch(() => null);
  if (
    typeof body?.ticket !== "string" ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.ticket)
  )
    return reply(403);
  const key = env("SUPABASE_SERVICE_ROLE_KEY"),
    url = env("SUPABASE_URL");
  if (!key || !url) return reply(503);
  async function post(endpoint: string, headers: Record<string, string>, data: string) {
    const r = await send(endpoint, {
      method: "POST",
      headers,
      body: data,
      signal: AbortSignal.timeout(9000),
    });
    if (!r.ok) {
      throw new DeliveryError(fcmFailure(r.status, await r.json().catch(() => null)));
    }
    return r.json();
  }
  const rpc = (name: string, args: object = {}) =>
    post(
      url + "/rest/v1/rpc/" + name,
      { apikey: key!, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      JSON.stringify(args),
    );
  try {
    if ((await rpc("consume_reminder_tick", { p_ticket: body.ticket })) !== true) return reply(403);
    if (!notificationTTL(clock())) return reply(200, { adiados: true });
    const encoded = env("FIREBASE_SERVICE_ACCOUNT_B64") || (await rpc("firebase_service_account"));
    const account = JSON.parse(atob(encoded));
    if (!contaValida(account)) return reply(503);
    const auth = await post(
      "https://oauth2.googleapis.com/token",
      { "Content-Type": "application/x-www-form-urlencoded" },
      new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await jwtDaConta(account),
      }).toString(),
    );
    if (!auth.access_token) return reply(503);
    // Reservar apenas depois de confirmar a autenticação do Firebase.
    if (!notificationTTL(clock())) return reply(200, { adiados: true });
    const jobs: Job[] = await rpc("claim_reminder_push");
    const expired = new Set<string>();
    const motivos: Record<string, number> = {};
    let failures = 0;
    function fail(code: string) {
      failures++;
      motivos[code] = (motivos[code] ?? 0) + 1;
    }
    for (let i = 0; i < jobs.length; i += 12) {
      await Promise.all(
        jobs.slice(i, i + 12).map(async (job) => {
          const path = job.destination;
          if (
            path !== "/painel" &&
            path !== "/agenda" &&
            path !== "/tarefas" &&
            path !== "/reativacao"
          ) {
            fail("DESTINO_INVALIDO");
            return;
          }
          const now = clock();
          const ttl = notificationTTL(now);
          if (!ttl) {
            fail("FORA_DO_HORARIO");
            return;
          }
          try {
            await post(
              "https://fcm.googleapis.com/v1/projects/" +
                encodeURIComponent(account.project_id) +
                "/messages:send",
              { Authorization: "Bearer " + auth.access_token, "Content-Type": "application/json" },
              JSON.stringify({
                message: {
                  token: job.device_token,
                  data: {
                    tipo: "reminder",
                    url: path,
                    expiresAt: String(now.getTime() + ttl * 1000),
                  },
                  notification: {
                    title: path === "/reativacao" ? "Chip Carblock" : "CarBlock",
                    body:
                      path === "/painel"
                        ? "Confira os avisos no sistema."
                        : path === "/agenda"
                          ? "Confira sua agenda."
                          : path === "/reativacao"
                            ? "Reativação pendente. Confira se a linha já está ativa."
                            : "Confira suas tarefas da equipe.",
                  },
                  webpush: { headers: { TTL: String(ttl) } },
                },
              }),
            );
          } catch (err) {
            const code = err instanceof DeliveryError ? err.message : "REDE_OU_RESPOSTA";
            if (code === "UNREGISTERED") expired.add(job.device_token);
            fail(code);
          }
        }),
      );
    }
    let desativados = 0;
    let erroLimpeza = false;
    if (expired.size) {
      try {
        desativados = await rpc("retire_unregistered_push", { p_tokens: [...expired] });
      } catch {
        erroLimpeza = true;
      }
    }
    return reply(failures ? 502 : 200, {
      reservados: jobs.length,
      falhas: failures,
      motivos,
      desativados,
      erroLimpeza,
    });
  } catch {
    return reply(503);
  }
}
