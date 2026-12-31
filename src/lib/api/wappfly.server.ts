import { z } from "zod";
const base = "https://wappfly.com/api/";
const session = z.object({
  id: z.number().int(),
  status: z.literal("connected"),
  phone_jid: z.string(),
});
const quota = z.object({
  quota: z.number().int().nonnegative(),
  requests_left: z.number().int().nonnegative(),
  plan: z.object({ name: z.string() }),
});
export async function verifyWappfly(token: string, phone: string) {
  async function read(path: "me" | "status") {
    const response = await fetch(base + path, {
      headers: { "X-API-Token": token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    }).catch(() => null);
    if (!response?.ok) throw Error("Falha na consulta à Wappfly. Confira o token e o pareamento.");
    return response.json().catch(() => null);
  }
  const account = z.object({ session, user: quota }).safeParse(await read("me"));
  const matches = (jid: string) => /^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(jid)?.[1] === phone;
  const error = "A Wappfly não confirmou o número financeiro conectado. Confira o pareamento.";
  if (!account.success || !matches(account.data.session.phone_jid)) throw Error(error);
  const live = session.safeParse(await read("status"));
  if (!live.success || live.data.id !== account.data.session.id || !matches(live.data.phone_jid))
    throw Error(error);
  const user = account.data.user;
  return { plan: user.plan.name, limit: user.quota, left: user.requests_left };
}
export async function sendWappflyTest(token: string, to: string) {
  const res = await fetch(base + "messages/send", {
    method: "POST",
    headers: { "X-API-Token": token, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      to: to + "@s.whatsapp.net",
      wait: 5,
      text: "Teste interno do WhatsApp financeiro da CarBlock.",
    }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  const reference =
    typeof data?.msg_id === "string" && data.msg_id.length <= 200 ? data.msg_id : null;
  if (res?.status === 202 && data?.queued === true) return { state: "queued", reference };
  if (
    res?.status === 200 &&
    data?.sent === true &&
    data.status === "sent" &&
    typeof data.wa_msg_id === "string" &&
    data.wa_msg_id
  )
    return { state: "sent", reference };
  if (
    res &&
    ((res.status >= 400 && res.status < 500) || (res.status === 502 && data?.status === "failed"))
  )
    return { state: "refused", reference };
  return { state: "unknown", reference };
}
