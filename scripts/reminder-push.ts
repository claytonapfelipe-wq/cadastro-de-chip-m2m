// Executar apenas no servidor pelo agendador. Nunca imprimir tokens ou conteúdo de tarefas.
import { createClient } from "@supabase/supabase-js";
import { lerCredencial, enviarFcm } from "../src/lib/api/push.server";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const cred = lerCredencial();
const origin = new URL(process.env.CARBLOCK_ORIGIN ?? "http://localhost");
if (!key || !cred || origin.protocol !== "https:")
  throw Error("Configure as credenciais do agendador e a origem HTTPS.");
const db = createClient("https://zebkdaihkkcjikndaduo.supabase.co", key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await db.rpc("claim_reminder_push");
if (error) throw Error("Falha ao reservar avisos: " + error.code);
const jobs = data as { destination: string; device_token: string }[];
let failures = 0;
for (const path of ["/agenda", "/tarefas"]) {
  const tokens = jobs.filter((j) => j.destination === path).map((j) => j.device_token);
  if (!tokens.length) continue;
  const body = path === "/agenda" ? "Confira sua agenda." : "Confira suas tarefas da equipe.";
  const results = await enviarFcm(
    cred,
    tokens,
    "CarBlock",
    body,
    { tipo: "reminder", url: path },
    origin.origin + path,
  );
  failures += results.filter((r) => !r.ok).length;
}
console.log({ reservados: jobs.length, falhas: failures });
if (failures) process.exitCode = 1;
