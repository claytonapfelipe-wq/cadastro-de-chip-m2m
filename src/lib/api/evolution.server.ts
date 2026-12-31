export async function evolution(
  secrets: Record<string, string>,
  operation: "connect" | "verify" | "test",
  phone: string,
  to: string | undefined,
  log: (event: string, destination: string) => Promise<boolean>,
) {
  const root = secrets["CARBLOCK_EVO_URL"]?.trim().replace(/\/+$/, "");
  const name = secrets["CARBLOCK_EVO_INSTANCE"]?.trim();
  const key = secrets["CARBLOCK_EVO_KEY"]?.trim() ?? "";
  if (
    !root ||
    !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(root) ||
    !name ||
    !/^[-\w]{1,80}$/.test(name) ||
    !key
  )
    throw Error("Confira URL HTTPS, instância e chave da Evolution no Vault.");
  async function request(path: string, body?: object) {
    const response = await fetch(root + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      headers: { apikey: key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok || !data)
      throw Error("Evolution indisponível. Confira licença, instância e credenciais.");
    return data;
  }
  const state = await request("/instance/connectionState/" + name);
  if (state.instance?.instanceName !== name) throw Error("Instância não confirmada.");
  if (state.instance.state !== "open") {
    if (operation !== "connect")
      throw Error("WhatsApp ainda desconectado. Gere ou leia o QR Code.");
    if (!(await log("connect_start", phone))) throw Error("Falha ao registrar conexão.");
    const { base64 } = await request("/instance/connect/" + name);
    if (
      typeof base64 !== "string" ||
      base64.length > 200000 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(base64)
    )
      throw Error("QR Code indisponível. Verifique a conexão antes de tentar novamente.");
    return { qr: base64, number: "", accepted: false };
  }
  const list = await request("/instance/fetchInstances?instanceName=" + encodeURIComponent(name));
  const account = Array.isArray(list) && list.length === 1 ? list[0] : null;
  if (
    account?.name !== name ||
    account.connectionStatus !== "open" ||
    account.ownerJid?.split("@")[0]?.split(":")[0] !== phone
  ) {
    await log("verification_failed", phone);
    throw Error("A Evolution não confirmou o número financeiro nesta instância.");
  }
  if (operation === "test") {
    if (!to || !(await log("test_start", to)))
      throw Error("Confira horário, destinatário e intervalo de cinco minutos.");
    const result = await request("/message/sendText/" + name, {
      number: to,
      text: "Teste interno de conexão do WhatsApp financeiro da CarBlock.",
    }).catch(() => null);
    const accepted = !!result?.key?.id && result.key.fromMe === true;
    await log(accepted ? "test_accepted" : "test_unknown", to);
    if (!accepted) throw Error("Resultado incerto. Confira o celular antes de repetir.");
  } else await log("verified", phone);
  return { qr: "", number: "+" + phone, accepted: operation === "test" };
}
