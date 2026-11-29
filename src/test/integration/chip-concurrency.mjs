// Opt-in real concurrent writes. Install the rollback-only helper through the
// migration tool, supply an etapa3sql_ test account ID, run this script, then
// remove the helper and the test account. No business records can commit.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";

const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const service = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const id = process.env["CHIP_TEST_USER_ID"];
if (!url || !key || !service || !id) throw new Error("Ambiente de teste incompleto.");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, service, opts);
const profile = await admin.from("profiles").select("email, username").eq("id", id).single();
if (profile.error || !profile.data.username.startsWith("etapa3sql_"))
  throw new Error("Use somente o colaborador temporário de teste.");
const password = crypto.randomUUID() + "!";
assert.equal((await admin.auth.admin.updateUserById(id, { password })).error, null);
const db = createClient(url, key, opts);
const signIn = await db.auth.signInWithPassword({ email: profile.data.email, password });
assert.equal(signIn.error, null);
async function count(table) {
  const r = await admin.from(table).select("id", { count: "exact", head: true });
  assert.equal(r.error, null);
  return r.count;
}
const before = await Promise.all([
  count("chips"),
  count("chip_history"),
  count("suppliers"),
  count("audit_log"),
]);
async function concurrent(label, first, second) {
  const one = db.rpc("chip_concurrency_rollback", { ...first, p_delay: 5 }).then((r) => r);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const started = performance.now();
  const two = db.rpc("chip_concurrency_rollback", { ...second, p_delay: 0 }).then((r) => r);
  const [a, b] = await Promise.all([one, two]);
  assert.equal(a.error?.message, "CHIP_CONCURRENCY_ROLLBACK");
  assert.equal(b.error?.message, "CHIP_CONCURRENCY_ROLLBACK");
  const waited = performance.now() - started;
  assert.ok(
    waited >= 3500,
    `${label}: a segunda gravação não aguardou a primeira (${Math.round(waited)} ms)`,
  );
  console.log(
    `${label}: duas gravações reais serializadas e revertidas (${Math.round(waited)} ms de espera).`,
  );
}
await concurrent(
  "Linha repetida",
  { p_line: "000555", p_iccid: "000555111" },
  { p_line: "000555", p_iccid: "000555222" },
);
await concurrent(
  "ICCID único",
  { p_line: "000666", p_iccid: "000666111" },
  { p_line: "000777", p_iccid: "000666111" },
);
const after = await Promise.all([
  count("chips"),
  count("chip_history"),
  count("suppliers"),
  count("audit_log"),
]);
assert.deepEqual(after, before, "Nenhum registro de negócio ou auditoria pode permanecer.");
await db.auth.signOut();
console.log("2 testes de concorrência passaram; nenhuma gravação persistiu.");
