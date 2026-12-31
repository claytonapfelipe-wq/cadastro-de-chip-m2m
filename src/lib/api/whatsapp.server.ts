import { verifyWappfly, sendWappflyTest } from "./wappfly.server";
import { evolution } from "./evolution.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireActiveAdmin } from "./core.server";
import { z } from "zod";

type DB = SupabaseClient<Database>;
const credentials = z.object({
  personal: z.boolean().optional(),
  open: z.boolean(),
  credentials: z.record(z.string(), z.string()),
});
const endpoint = "https://zernio.com/api/v1/";
export async function whatsappConnection(
  caller: DB,
  admin: DB,
  actor: string,
  operation: "connect" | "status" | "verify" | "test",
  expected?: string,
  provider = "zernio",
) {
  await requireActiveAdmin(caller, actor);
  const config = await admin.rpc("wa_config_v2" as never, { actor } as never);
  const parsed = credentials.safeParse(config.data);
  if (config.error || !parsed.success)
    throw Error("Não foi possível consultar a configuração protegida.");
  const { open, credentials: secrets } = parsed.data;
  const profile = secrets["CARBLOCK_ZERNIO_PROFILE"]?.trim();
  const token = secrets["CARBLOCK_ZERNIO_KEY"]?.trim();
  const phone = secrets["CARBLOCK_WA_NUMBER"]?.trim();
  const to = secrets["CARBLOCK_WA_TEST_NUMBER"]?.trim();
  const validPhone = phone && /^[1-9]\d{9,14}$/.test(phone);
  const validTo = to && to !== phone && /^[1-9]\d{9,14}$/.test(to);
  const active =
    secrets["CARBLOCK_WA_PROVIDER"]?.trim() ||
    (secrets["CARBLOCK_WAPPFLY_TOKEN"]?.trim() ? "wappfly" : "zernio");
  const wapi = active === "wapi";
  const evo = active === "evolution";
  const fly = active === "wappfly";
  const flyToken = secrets["CARBLOCK_WAPPFLY_TOKEN"]?.trim();
  if (!wapi && !fly && !evo && active !== "zernio") throw Error("Provedor inválido no Vault.");
  async function testResult(outcome: string | null = null, reference: string | null = null) {
    const response = await admin.rpc(
      "wa_test_result" as never,
      { actor, outcome, reference } as never,
    );
    if (response.error && outcome)
      throw Error("Falha ao registrar o retorno. Confira a Wappfly antes de repetir.");
    const value: unknown = response.data;
    return typeof value === "string" ? value : null;
  }
  const status = {
    lastTest: fly && operation === "status" ? await testResult() : null,
    wapi,
    evo,
    fly,
    personal: (wapi || fly) && parsed.data.personal === true,
    provider: active,
    queued: false,
    usage: null as Awaited<ReturnType<typeof verifyWappfly>> | null,
    qr: "",
    hasUrl: !!secrets["CARBLOCK_EVO_URL"],
    open: wapi || open,
    authUrl: "",
    hasProfile: wapi
      ? !!secrets["CARBLOCK_WAPI_INSTANCE"]
      : evo
        ? !!secrets["CARBLOCK_EVO_INSTANCE"]
        : !!profile && /^[a-f0-9]{24}$/i.test(profile),
    hasToken: wapi
      ? !!secrets["CARBLOCK_WAPI_TOKEN"]
      : fly
        ? !!flyToken
        : evo
          ? !!secrets["CARBLOCK_EVO_KEY"]
          : !!token,
    hasPhone: !!validPhone,
    recipient: validTo ? to.slice(-4) : null,
  };
  if (operation === "status") return { ...status, number: "", accepted: false };
  const log = async (event_name: string, destination: string) => {
    const result = await admin.rpc(
      "carblock_wa_log" as never,
      { actor, event_name, destination: destination.slice(-4) } as never,
    );
    if (result.error)
      throw Error("Falha de auditoria. Confira o histórico antes de repetir a operação.");
    return result.data === true;
  };
  if (provider !== active) throw Error("Provedor alterado. Atualize a página.");
  if (wapi) {
    if (!validPhone || !status.hasToken || !status.hasProfile)
      throw Error("Complete os dados da W-API no Vault.");
    if (operation === "test" && (!validTo || expected !== to.slice(-4)))
      throw Error("Confira autorização e destino do teste.");
    const response = await admin.rpc(
      "wa_wapi" as never,
      { actor, op: operation, expected: expected ?? null } as never,
    );
    const parsedResult = z
      .object({
        state: z.string(),
        number: z.string().optional(),
        qr: z
          .string()
          .max(200000)
          .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/)
          .optional(),
        code: z.number().optional(),
      })
      .safeParse(response.data);
    if (response.error || !parsedResult.success)
      throw Error("Resultado indisponível. Confira o painel W-API antes de repetir.");
    const r = parsedResult.data;
    if (operation === "connect" && r.state === "qr" && r.qr)
      return { ...status, qr: r.qr, number: "", accepted: false };
    if (operation !== "test" && r.state === "verified" && r.number === "+" + phone)
      return { ...status, number: r.number, accepted: false };
    if (operation === "test" && r.state === "accepted")
      return { ...status, number: "+" + phone, accepted: true };
    const errors: Record<string, string> = {
      blocked: "Aguarde cinco minutos entre testes.",
      offline: "Não foi possível verificar a conexão da W-API.",
      mismatch: "A W-API não confirmou o número financeiro. Confira a instância no painel.",
      qr_missing:
        "QR indisponível. Faça o pareamento no painel da W-API e clique em Verificar conexão.",
      refused: "A W-API recusou o pedido. Confira o plano e o destinatário.",
    };
    const message =
      r.code === 401 || r.code === 403
        ? "Confira o token e o ID da instância W-API."
        : (errors[r.state] ?? "Resultado incerto. Confira a W-API antes de repetir.");
    throw Error(message + (r.code && r.code >= 400 ? " HTTP " + r.code : ""));
  }
  if (fly) {
    if (operation === "connect") throw Error("Faça o pareamento no painel Wappfly.");
    if (!validPhone || !flyToken) throw Error("Confira o número e o token Wappfly no Vault.");
    if (operation === "test" && (!validTo || !open || expected !== to.slice(-4)))
      throw Error("Verifique o horário e o destinatário de teste.");
    const usage = await verifyWappfly(flyToken, phone).catch(async (e) => {
      await log("verification_failed", phone);
      throw e;
    });
    const verified = { ...status, usage, number: "+" + phone, accepted: false };
    if (operation === "verify") {
      await log("verified", phone);
      return verified;
    }
    if (!usage.left) throw Error("Cota da Wappfly esgotada.");
    if (!validTo || !(await log("test_start", to)))
      throw Error("Aguarde cinco minutos entre testes e confira a autorização do destino.");
    const { state: result, reference } = await sendWappflyTest(flyToken, to);
    const accepted = result === "sent" || result === "queued";
    const lastTest = await testResult(
      result === "queued"
        ? "test_queued"
        : accepted
          ? "test_accepted"
          : result === "refused"
            ? "test_refused"
            : "test_unknown",
      reference,
    );
    if (!accepted)
      throw Error(
        result === "refused"
          ? "Teste recusado. Confira o e-mail verificado e a cota da Wappfly."
          : "Resultado incerto. Confira o celular antes de repetir.",
      );
    return { ...verified, lastTest, accepted, queued: result === "queued" };
  }
  if (evo) {
    if (!validPhone) throw Error("Confira o número financeiro.");
    if (operation === "test" && (!validTo || !open || expected !== to.slice(-4)))
      throw Error("Verifique o horário e o destinatário de teste.");
    return { ...status, ...(await evolution(secrets, operation, phone, to, log)) };
  }
  if (!validPhone || !token || !profile || !status.hasProfile)
    throw Error("Complete a configuração no Supabase Vault.");
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };

  async function read(path: string) {
    const r = await fetch(endpoint + path, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    }).catch(() => null);
    if (!r?.ok) return null;
    return r.json().catch(() => null);
  }
  if (operation === "connect") {
    const query = new URLSearchParams({
      profileId: profile,
      onboarding: "business_app",
      signup: "hosted",
      expectedPhoneNumber: "+" + phone,
    });
    const result = await read("connect/whatsapp?" + query);
    const url = z.string().url().safeParse(result?.authUrl);
    if (
      !url.success ||
      !["https://zernio.com", "https://www.zernio.com"].includes(new URL(url.data).origin)
    )
      throw Error("Não foi possível iniciar a autorização. Confira a chave e o perfil da Zernio.");
    await log("connect_start", phone);
    return { ...status, authUrl: url.data, number: "", accepted: false };
  }
  const list = await read(
    "accounts?" +
      new URLSearchParams({ profileId: profile, platform: "whatsapp", status: "connected" }),
  );
  const account = z
    .object({
      _id: z.string().min(1),
      platform: z.literal("whatsapp"),
      isActive: z.literal(true),
      profileId: z.union([z.literal(profile), z.object({ _id: z.literal(profile) })]),
    })
    .safeParse(list?.accounts?.length === 1 ? list.accounts[0] : null);
  if (!account.success) {
    await log("verification_failed", phone);
    throw Error(
      "A Zernio não confirmou uma única conta WhatsApp ativa. Confira o perfil e conclua a autorização.",
    );
  }
  const accountId = account.data._id;
  const info = await read("whatsapp/number-info?" + new URLSearchParams({ accountId }));
  const number = info?.phone?.display_phone_number;
  if (
    typeof number !== "string" ||
    number.replace(/\D/g, "") !== phone ||
    info.phone.status !== "CONNECTED" ||
    info.phone.health_status?.can_send_message === "BLOCKED" ||
    info.waba?.health_status?.can_send_message === "BLOCKED"
  ) {
    await log("verification_failed", phone);
    throw Error(
      "A Meta não confirmou o número financeiro conectado e disponível. Confira o canal na Zernio.",
    );
  }
  const verified = { ...status, number: "+" + phone, accepted: false };
  if (operation === "verify") {
    await log("verified", phone);
    return verified;
  }
  if (!validTo || !open || !expected || expected !== to.slice(-4))
    throw Error("Verifique o horário e o destinatário de teste.");
  if (!(await log("test_start", to)))
    throw Error(
      "Envio bloqueado. Respeite o horário comercial e aguarde cinco minutos entre testes.",
    );
  const response = await fetch("https://api.zernio.com/v2/messages", {
    method: "POST",
    redirect: "error",
    headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      accountId,
      to: "+" + to,
      template: { name: "hello_world", language: "en_US", components: [] },
    }),
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  const accepted = !!response?.ok && !!body?.messageId;
  const refused = response && response.status >= 400 && response.status < 500;
  await log(accepted ? "test_accepted" : refused ? "test_refused" : "test_unknown", to);
  if (!accepted)
    throw Error(
      refused
        ? "A Zernio recusou o teste. Confira o destinatário autorizado, o modelo hello_world e a permissão de envio."
        : "Resultado incerto. Verifique o celular antes de repetir.",
    );
  return { ...verified, accepted: true };
}
