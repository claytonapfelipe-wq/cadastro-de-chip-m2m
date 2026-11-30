import { readFileSync, appendFileSync } from "node:fs";
const file = process.argv[2];
const status = JSON.parse(readFileSync(file, "utf8"));
const url = status.API_URL;
const pub = status.ANON_KEY || status.PUBLISHABLE_KEY;
const service = status.SERVICE_ROLE_KEY || status.SECRET_KEY;
const prod = "nixzalsoybgnnasddwyw";
function check(ok) { if (!ok) throw new Error("Configuração local inválida; execução bloqueada."); }
check(typeof url === "string" && !url.includes(prod));
const parsed = new URL(url);
check(parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) && parsed.port === "54321" && parsed.pathname === "/" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash);
check(typeof pub === "string" && typeof service === "string" && pub.length > 10 && service.length > 10 && pub !== service);
check(process.env.GITHUB_ENV);
const values = {
  LOCAL_HOMOLOGACAO: "1",
  SUPABASE_URL: parsed.origin,
  VITE_SUPABASE_URL: parsed.origin,
  SUPABASE_PUBLISHABLE_KEY: pub,
  VITE_SUPABASE_PUBLISHABLE_KEY: pub,
  SUPABASE_SERVICE_ROLE_KEY: service,
  LOCAL_BASE_URL: "http://127.0.0.1:3000",
  LOCAL_FIXTURE_FILE: process.env.RUNNER_TEMP + "/carblock-local-fixtures.json",
};
for (const [name, value] of Object.entries(values)) {
  check(typeof value === "string" && !/[\r\n]/.test(value));
  if (name.includes("KEY")) console.log("::add-mask::" + value);
  appendFileSync(process.env.GITHUB_ENV, name + "=" + value + "\n");
}
console.log("Variáveis locais geradas pela CLI e mascaradas.");
