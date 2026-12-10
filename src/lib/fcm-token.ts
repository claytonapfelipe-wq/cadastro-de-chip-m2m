/**
 * Token de acesso ao Firebase Cloud Messaging.
 *
 * Não usa `firebase-admin`: aquela biblioteca depende de `http2`, e o
 * servidor do app (Cloudflare Workers) não tem `http2` — o envio para o
 * celular falhava com "The http2.connect method is not implemented".
 *
 * Aqui o token é montado do mesmo jeito que o Google exige (JWT assinado
 * com a chave privada da conta de serviço, RS256) mas com a WebCrypto, que
 * existe em qualquer servidor e no navegador.
 */

export type ContaServico = {
  project_id: string;
  client_email: string;
  private_key: string;
};

const ESCOPO = "https://www.googleapis.com/auth/firebase.messaging";
const AUDIENCIA = "https://oauth2.googleapis.com/token";

/** Base64 sem +, / nem = — é o formato que o JWT usa. */
export function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlTexto(texto: string): string {
  return base64Url(new TextEncoder().encode(texto));
}

/** A chave PEM da conta de serviço vira bytes PKCS#8. */
export function chaveDePem(pem: string): Uint8Array<ArrayBuffer> {
  const limpo = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const bytes = Uint8Array.from(atob(limpo), (c) => c.charCodeAt(0));
  return bytes;
}

/** JWT assinado (RS256) que o Google troca pelo token de acesso. */
export async function jwtDaConta(
  conta: Pick<ContaServico, "client_email" | "private_key">,
  agoraEmSegundos: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const cabecalho = base64UrlTexto(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corpo = base64UrlTexto(
    JSON.stringify({
      iss: conta.client_email,
      scope: ESCOPO,
      aud: AUDIENCIA,
      iat: agoraEmSegundos,
      exp: agoraEmSegundos + 3600,
    }),
  );
  const semAssinatura = `${cabecalho}.${corpo}`;

  const chave = await crypto.subtle.importKey(
    "pkcs8",
    chaveDePem(conta.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const assinatura = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    chave,
    new TextEncoder().encode(semAssinatura),
  );
  return `${semAssinatura}.${base64Url(new Uint8Array(assinatura))}`;
}

/** O que o Google exige na conta de serviço, para avisar cedo se faltar. */
export function contaValida(c: Partial<ContaServico> | null | undefined): c is ContaServico {
  return Boolean(
    c &&
      typeof c.project_id === "string" &&
      c.project_id.trim() &&
      typeof c.client_email === "string" &&
      c.client_email.includes("@") &&
      typeof c.private_key === "string" &&
      c.private_key.includes("PRIVATE KEY"),
  );
}
