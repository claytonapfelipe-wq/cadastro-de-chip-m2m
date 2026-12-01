// Carregado antes de módulos de integração, seed, servidor e E2E.
const prod = "nixzalsoybgnnasddwyw";
const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
function local(raw, ports) {
  if (typeof raw !== "string" || raw.includes(prod)) throw new Error("Destino não local bloqueado.");
  const u = new URL(raw);
  if (u.protocol !== "http:" || !hosts.has(u.hostname) || !ports.includes(u.port) || u.username || u.password) throw new Error("Destino não local bloqueado.");
  return u;
}
if (process.env.LOCAL_HOMOLOGACAO !== "1") throw new Error("Somente homologação local.");
const db = local(process.env.SUPABASE_URL, ["54321"]);
const vite = local(process.env.VITE_SUPABASE_URL, ["54321"]);
const base = local(process.env.LOCAL_BASE_URL, ["3000"]);
if (db.origin !== vite.origin || db.pathname !== "/" || vite.pathname !== "/" || base.pathname !== "/" || db.search || vite.search || base.search || db.hash || vite.hash || base.hash) throw new Error("URLs locais inconsistentes.");
for (const name of ["SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (!process.env[name]) throw new Error("Variável local ausente: " + name);
}
if (process.env.SUPABASE_PUBLISHABLE_KEY !== process.env.VITE_SUPABASE_PUBLISHABLE_KEY) throw new Error("Chaves públicas locais inconsistentes.");
const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const raw = input instanceof Request ? input.url : String(input);
  local(raw, ["54321", "3000"]);
  // Não seguir redirecionamentos capazes de sair do ambiente local.
  return originalFetch(input, { ...init, redirect: "error" });
};
