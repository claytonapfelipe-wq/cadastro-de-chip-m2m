/**
 * Envio do relatório mensal por e-mail (15/12/2026)
 *
 * A ponte de e-mail do sistema (`send-email`) aceita `attachments` com o
 * conteúdo em base64; conferi que ele recusa antes o destinatário inválido,
 * ou seja, o campo de anexo passa pela validação.
 *
 * O arquivo é gerado aqui mesmo, no servidor, e vai anexado. Nada de mandar
 * link: o cliente abre e confere sem depender de login.
 */

export type AnexoEmail = { filename: string; content: string; encoding: "base64" };

type Resposta = { ok?: boolean; error?: string; id?: string };

/** Envia um e-mail com anexo pela ponte do sistema. Não lança: devolve o motivo. */
export async function enviarComAnexo(args: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  anexos: AnexoEmail[];
  bridgeUrl: string;
  secret: string;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    fromName: string;
  };
}): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const corpo = {
    host: args.smtp.host,
    port: args.smtp.port,
    secure: args.smtp.secure,
    user: args.smtp.user,
    pass: args.smtp.pass,
    from: `${args.smtp.fromName} <${args.smtp.from}>`,
    to: args.to,
    subject: args.subject,
    text: args.text,
    ...(args.html ? { html: args.html } : {}),
    attachments: args.anexos,
  };

  let resp: Response;
  try {
    resp = await fetch(args.bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-carblock-secret": args.secret },
      body: JSON.stringify(corpo),
    });
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : "A ponte de e-mail não respondeu." };
  }

  let json: Resposta = {};
  try {
    json = (await resp.json()) as Resposta;
  } catch {
    /* resposta sem JSON: usa o status */
  }
  if (!resp.ok || json.error) {
    return { ok: false, motivo: json.error ?? `A ponte respondeu ${resp.status}.` };
  }
  return { ok: true };
}
