import { contaValida, jwtDaConta } from "../../../src/lib/fcm-token.ts";

type Job = { destination: string; device_token: string };
const reply = (status: number, body: object = {}) => Response.json(body, { status });
export async function handle(req: Request, env: (key: string) => string | undefined, send = fetch) {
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
    if (!r.ok) throw Error("indisponível");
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
    const jobs: Job[] = await rpc("claim_reminder_push");
    let failures = 0;
    for (let i = 0; i < jobs.length; i += 12) {
      await Promise.all(
        jobs.slice(i, i + 12).map(async (job) => {
          const path = job.destination;
          if (path !== "/agenda" && path !== "/tarefas" && path !== "/reativacao") {
            failures++;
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
                  data: { tipo: "reminder", url: path },
                  notification: {
                    title: path === "/reativacao" ? "Chip Carblock" : "CarBlock",
                    body:
                      path === "/agenda"
                        ? "Confira sua agenda."
                        : path === "/reativacao" ? "Reativação pendente. Confira se a linha já está ativa." : "Confira suas tarefas da equipe.",
                  },
                  webpush: { headers: { TTL: "300" } },
                },
              }),
            );
          } catch {
            failures++;
          }
        }),
      );
    }
    return reply(failures ? 502 : 200, { reservados: jobs.length, falhas: failures });
  } catch {
    return reply(503);
  }
}
if (import.meta.main) Deno.serve((req) => handle(req, (key) => Deno.env.get(key)));
