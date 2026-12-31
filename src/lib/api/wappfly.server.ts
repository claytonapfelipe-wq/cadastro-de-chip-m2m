import { z } from "zod";

export async function verifyWappfly(token: string, phone: string) {
  async function read(path: "me" | "status") {
    const response = await fetch("https://wappfly.com/api/" + path, {
      headers: { "X-API-Token": token, Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    }).catch(() => null);
    if (response?.status === 429)
      throw Error("Limite da Wappfly atingido. Confira a cota no painel.");
    if (!response?.ok) throw Error("Falha ao consultar a Wappfly. Confira o token e o pareamento.");
    const data = await response.json().catch(() => null);
    const parsed = z
      .object({
        phone: z.string().optional(),
        jid: z.string().optional(),
        connected: z.boolean().optional(),
        status: z.string().optional(),
      })
      .safeParse(data);
    if (!parsed.success) throw Error("Resposta da Wappfly não reconhecida.");
    return parsed.data;
  }
  const me = await read("me");
  const ids = [me.phone, me.jid].filter((v): v is string => !!v);
  if (
    !ids.length ||
    ids.some((v) => v.replace(/^\+/, "").replace(/@s\.whatsapp\.net$/, "") !== phone)
  )
    throw Error(
      "Não foi possível confirmar o número financeiro na Wappfly. Confira a sessão e o formato da resposta.",
    );
  const status = await read("status");
  if (
    status.connected === false ||
    (status.status !== undefined ? status.status !== "connected" : status.connected !== true)
  )
    throw Error("A Wappfly não confirmou uma conexão ativa. Confira o pareamento.");
}
