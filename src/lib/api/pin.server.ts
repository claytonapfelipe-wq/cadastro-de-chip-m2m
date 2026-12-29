import { getCookie, setCookie, getRequest } from "@tanstack/react-start/server";
import { deviceMeta } from "@/lib/device";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import {
  acceptablePin,
  invalidPin,
  lockedPin,
  type loginInput,
  type manageInput,
  type recoveryInput,
} from "@/lib/pin";
import type { z } from "zod";
import { AppError, login, GENERIC_LOGIN_ERROR } from "./core.server";
import { createAnonServerClient } from "./clients.server";

const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, "0")).join("");
const encode = (s: string) => new TextEncoder().encode(s);
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
const digest = async (s: string) => hex(await crypto.subtle.digest("SHA-256", encode(s)));
// A keyed fingerprint permits a unique index without storing searchable six-digit plaintext.
export async function fingerprint(pin: string) {
  const secret = process.env["CARBLOCK_PIN_SECRET"] || process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) throw new Error("Proteção do PIN indisponível.");
  const key = await crypto.subtle.importKey(
    "raw",
    encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encode("carblock:pin:v1:" + pin)));
}
type Actor = { userId: string; claims: { session_id?: unknown } };
function actor(c: Actor) {
  const sid = c.claims.session_id;
  if (typeof sid !== "string") throw new AppError("Entre novamente.");
  return { uid: c.userId, sid };
}
const cookieName = "__Host-carblock-device";
function deviceCookie(create = false) {
  const previous = getCookie(cookieName);
  if (previous && /^[0-9a-f]{64}$/.test(previous)) return previous;
  if (!create) return "";
  const value = random();
  const preview =
    new URL(getRequest().url).hostname ===
    "id-preview--15f586e2-c516-4ebc-8d29-a9df6e59be08.lovable.app";
  setCookie(cookieName, value, {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: preview ? "none" : "lax",
    partitioned: preview,
    maxAge: 365 * 86400,
  });
  return value;
}
async function callPin(payload: Record<string, unknown>, cookie = deviceCookie()) {
  const p = {
    ...payload,
    device: cookie ? await digest(cookie) : null,
    meta: deviceMeta(getRequest().headers),
  };

  const { data, error } = await db.rpc("carblock_pin" as never, { p } as never);
  if (error || !data) throw new AppError("Verificação indisponível. Tente novamente.");
  return data as {
    status: string;
    issue?: boolean;
    uid: string;
    known?: boolean;
    bootstrap?: boolean;
    autoAdmin?: boolean;
  };
}
export async function sessionState(c: Actor) {
  return (await callPin({ ...actor(c), op: "session" })).status === "ok";
}
async function processPin(p: Record<string, unknown>, cookie = deviceCookie()) {
  const r = await callPin(p, cookie);
  if (r.status === "revoked") throw new AppError("Dispositivo não reconhecido. Entre novamente.");
  if (r.status === "locked") throw new AppError(lockedPin);
  if (!["enter", "create", "ok"].includes(r.status)) throw new AppError(invalidPin);
  return r;
}
export async function pinLogin(input: z.infer<typeof loginInput>, ip: string) {
  const client = createAnonServerClient();
  const tokens = await login(db, client, input, ip, true).catch(async (err) => {
    if (err instanceof AppError && err.message === GENERIC_LOGIN_ERROR)
      await callPin({ op: "denied", identifier: input.identifier.trim().toLowerCase() }).catch(
        () => undefined,
      );
    throw err;
  });
  let granted = false;
  try {
    const { data } = await client.auth.getClaims(tokens.access_token);
    if (!data?.claims.sub) throw new AppError("Entre novamente.");
    const who = actor({ userId: data.claims.sub, claims: data.claims });
    if (!input.step || !input.pin) {
      const token = deviceCookie(true);
      const r = await callPin({ ...who, op: "start" }, token);
      if (r.status === "locked") throw new AppError(lockedPin);
      if (!["create", "enter"].includes(r.status)) throw new AppError(invalidPin);
      return {
        known: r.known,
        bootstrap: r.bootstrap,
        autoAdmin: r.autoAdmin,
        agent: deviceMeta(getRequest().headers).agent,
        step: r.status === "create" ? ("create" as const) : ("enter" as const),
      };
    }
    if (!deviceCookie())
      throw new AppError(
        "Permita cookies e abra o sistema em uma aba própria para identificar este navegador.",
      );
    const code = random();
    const r = await callPin({
      label: input.label || deviceMeta(getRequest().headers).agent,
      ...who,
      op: input.step,
      current: input.step === "enter" ? await fingerprint(input.pin) : undefined,
      candidate:
        input.step === "create" && acceptablePin(input.pin)
          ? await fingerprint(input.pin)
          : undefined,
      rescue: await digest(code),
    });
    if (r.status === "pending" || r.status === "blocked")
      return { step: "denied" as const, blocked: r.status === "blocked" };
    if (r.status === "locked") throw new AppError(lockedPin);
    if (r.status !== "ok") throw new AppError(invalidPin);
    granted = true;
    return { step: "done" as const, tokens, code: r.issue ? code : null };
  } finally {
    if (!granted) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}
export async function checkSession(c: Actor) {
  await processPin({ ...actor(c), op: "session" });
}
export async function managePin(c: Actor, d: z.infer<typeof manageInput>) {
  const code = random();
  const r = await processPin({
    ...actor(c),
    op: d.op,
    current: await fingerprint(d.pin),
    candidate:
      d.op === "change" && acceptablePin(d.candidate) ? await fingerprint(d.candidate) : undefined,
    target: d.op === "reset" ? d.target : undefined,
    rescue: await digest(code),
  });
  return { code: r.issue ? code : null };
}
export async function recover(d: z.infer<typeof recoveryInput>) {
  const browser = deviceCookie(true);
  const key = await digest(d.code.toLowerCase());
  const candidate = acceptablePin(d.pin) ? await fingerprint(d.pin) : undefined;
  const { uid } = await processPin({ op: "recover", key, candidate }, browser);
  const { error } = await db.auth.admin.updateUserById(uid, { password: d.password });
  if (error) throw new AppError("Tente novamente com o mesmo código e uma nova senha forte.");
  const { data } = await db.from("profiles").select("username").eq("id", uid).single();
  if (!data) throw new AppError("Tente novamente com o mesmo código.");
  await processPin({ op: "finish", uid, key, candidate }, browser);
  return { username: data.username };
}
export async function approve(c: Actor, pin: string, authorization: string, carrier=false) {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) throw new AppError(invalidPin);
  const proof = crypto.randomUUID();
  await processPin({ ...actor(c), op: "approve", current: await fingerprint(pin), proof });
  return createClient<Database>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"]!,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: authorization, "x-pin-proof": proof,...(carrier?{"x-carrier-confirmed":"yes"}:{}) } },
    },
  );
}
