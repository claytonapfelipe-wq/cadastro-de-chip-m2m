import { notificationTTL } from "../notification-hours";
import { fcmFailure } from "@/lib/fcm-error";
/**
 * Disparo das notificações pelo Firebase Cloud Messaging.
 *
 * A conta de serviço (a chave privada do projeto) fica nas variáveis de
 * ambiente do servidor, em base64 — nunca no banco e nunca no navegador.
 * Sem ela, o envio diz o que falta em vez de falhar em silêncio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AppError } from "./core.server";
import { jwtDaConta, contaValida } from "@/lib/fcm-token";

type DB = SupabaseClient<Database>;

type Credencial = {
  project_id: string;
  client_email: string;
  private_key: string;
};

function daBase64(base64: string): Credencial | null {
  try {
    const json = JSON.parse(
      Buffer.from(base64, "base64").toString("utf8"),
    ) as Partial<Credencial>;
    if (!json.project_id || !json.client_email || !json.private_key) return null;
    return {
      project_id: json.project_id,
      client_email: json.client_email,
      // a chave colada no ambiente pode vir com \n escapado
      private_key: json.private_key.replace(/\\n/g, "\n"),
    };
  } catch {
    console.error("[push] conta de serviço inválida");
    return null;
  }
}

/** Lê a conta de serviço do ambiente (quando existir). */
export function lerCredencial(): Credencial | null {
  const base64 = process.env["FIREBASE_SERVICE_ACCOUNT_B64"];
  return base64 ? daBase64(base64) : null;
}

let cacheBanco: { valor: Credencial | null; quando: number } | null = null;

/**
 * Conta de serviço: ambiente primeiro; se não houver, vem do cofre do banco
 * (é onde a tela do sistema grava). Guarda por 60s para não ir ao banco a
 * cada notificação.
 */
async function credencialDoBanco(): Promise<Credencial | null> {
  const agora = Date.now();
  if (cacheBanco && agora - cacheBanco.quando < 60_000) return cacheBanco.valor;

  // endereço e chave pública já vêm embutidos no cliente do projeto
  const url = process.env["SUPABASE_URL"] ?? "https://zebkdaihkkcjikndaduo.supabase.co";
  const chave =
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    "sb_publishable_v7vV4k6Wzc1penDAIcGVQQ_2fDRMekw";

  try {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(url, chave, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.rpc("firebase_service_account");
    const valor = !error && typeof data === "string" ? daBase64(data) : null;
    cacheBanco = { valor, quando: agora };
    return valor;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Envio pelo FCM sobre HTTPS                                          */
/*                                                                     */
/* Era `firebase-admin`, que usa http2 — e o servidor do app (Cloudflare */
/* Workers) não tem http2: o envio para celular falhava SEMPRE, com     */
/* "The http2.connect method is not implemented". Em vez de depender    */
/* disso, falamos direto com a API HTTP v1 do FCM: é a mesma mensagem,  */
/* mesmo resultado, e roda em qualquer servidor.                        */
/* ------------------------------------------------------------------ */

/** Token OAuth do FCM, válido por 1h — guardado entre as chamadas. */
let tokenCache: { token: string; expira: number; conta: string } | null = null;

async function tokenOAuth(cred: Credencial): Promise<string> {
  if (
    tokenCache &&
    tokenCache.conta === cred.client_email &&
    tokenCache.expira > Date.now() + 60_000
  )
    return tokenCache.token;

  if (!contaValida(cred)) {
    throw new AppError(
      "A conta de serviço do Firebase está incompleta (projeto, e-mail ou chave). Confira em Configurações › Aplicativo.",
    );
  }
  const jwt = await jwtDaConta(cred);
  const resposta = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const json = (await resposta.json()) as { access_token?: string; error_description?: string };
  if (!resposta.ok || !json.access_token) {
    throw new AppError(
      `O Firebase recusou a conta de serviço: ${json.error_description ?? "sem permissão"}. Confira as chaves em Configurações › Aplicativo.`,
    );
  }
  tokenCache = {
    token: json.access_token,
    expira: Date.now() + 3500_000,
    conta: cred.client_email,
  };
  return json.access_token;
}

type ResultadoUm = {
  ok: boolean;
  token: string;
  codigo?: string | undefined;
  mensagem?: string | undefined;
  tokenMorto?: boolean;
};

/**
 * Manda uma mensagem para vários aparelhos, um a um pela API HTTP v1.
 * Devolve o resultado de cada token, para limpar os que não existem mais.
 */
export async function enviarFcm(
  cred: Credencial,
  tokens: string[],
  titulo: string,
  corpo: string,
  dados: Record<string, string>,
  link: string,
): Promise<ResultadoUm[]> {
  if (!notificationTTL()) throw new AppError("Notificações somente em dias úteis, das 9h às 18h.");
  const token = await tokenOAuth(cred);
  const url = `https://fcm.googleapis.com/v1/projects/${cred.project_id}/messages:send`;

  const resultados: ResultadoUm[] = [];
  // Em lotes pequenos para não abrir milhares de conexões de uma vez.
  const LOTE = 12;
  for (let i = 0; i < tokens.length; i += LOTE) {
    const pedaco = tokens.slice(i, i + LOTE);
    const parciais = await Promise.all(
      pedaco.map(async (alvo): Promise<ResultadoUm> => {
        const now = new Date();
        const ttl = notificationTTL(now);
        if (!ttl) return { ok: false, token: alvo, codigo: "FORA_DO_HORARIO" };
        const mensagem = {
          message: {
            token: alvo,
            notification: { title: titulo, body: corpo },
            data: { ...dados, expiresAt: String(now.getTime()+ttl*1000) },
            webpush: {
              headers: { TTL: String(ttl) },
              notification: {
                icon: "/icon-192.png",
                badge: "/icon-192.png",
                tag: dados["tipo"] ?? "carblock",
              },
              // O FCM aceita apenas links HTTPS. Rotas internas seguem em data.url para o service worker.
              ...(link.startsWith("https://") ? { fcm_options: { link } } : {}),
            },
          },
        };
        try {
          const r = await fetch(url, {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify(mensagem),
          });
          if (r.ok) return { ok: true, token: alvo };

          const erro = (await r.json().catch(() => ({}))) as {
            error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
          };
          const codigo = fcmFailure(r.status, erro);
          const morto = codigo === "UNREGISTERED";
          return {
            ok: false,
            token: alvo,
            codigo,
            mensagem: erro.error?.message,
            tokenMorto: morto,
          };
        } catch (e) {
          return {
            ok: false,
            token: alvo,
            codigo: "rede",
            mensagem: e instanceof Error ? e.message : "sem conexão",
          };
        }
      }),
    );
    resultados.push(...parciais);
  }
  return resultados;
}

/** Diz se o disparo está pronto, para a tela mostrar a verdade. */
export async function pushEnvioConfigurado(): Promise<boolean> {
  return (lerCredencial() ?? (await credencialDoBanco())) !== null;
}

/** Projeto configurado, para a tela exibir. */
export async function pushProjeto(): Promise<string | null> {
  const c = lerCredencial() ?? (await credencialDoBanco());
  return c?.project_id ?? null;
}

export type ResultadoEnvio = {
  enviados: number;
  removidos: number;
  falhas: { quantidade: number; motivo: string } | null;
};

/**
 * Envia para todos os aparelhos ativos e limpa os tokens que o Firebase
 * disse não existirem mais (troca de celular, app desinstalado, etc.).
 */
export async function enviarParaTodos(
  caller: DB,
  titulo: string,
  corpo: string,
  dados: Record<string, string> = {},
  paraUsuario: string | null = null,
): Promise<ResultadoEnvio> {
  if (!notificationTTL()) return { enviados: 0, removidos: 0, falhas: null };
  const { data, error } = await caller.rpc(
    "push_active_tokens" as never,
    (paraUsuario ? { p_user: paraUsuario } : {}) as never,
  );
  if (error) throw new AppError("Não foi possível ler os aparelhos cadastrados.");

  const aparelhos = (data ?? []) as { id: string; token: string }[];
  const tokens = aparelhos.map((a) => a.token).filter(Boolean);
  if (!tokens.length) {
    return { enviados: 0, removidos: 0, falhas: null };
  }

  const cred = lerCredencial() ?? (await credencialDoBanco());
  if (!cred) {
    throw new AppError(
      "O envio de notificações ainda não está instalado: falta a conta de serviço do Firebase.",
    );
  }

  const resultados = await enviarFcm(
    cred,
    tokens,
    titulo,
    corpo,
    dados,
    dados["url"] ?? "/tarefas",
  );

  const enviados = resultados.filter((r) => r.ok).length;
  const mortos = resultados.filter((r) => !r.ok && r.tokenMorto).map((r) => r.token);
  const motivos = new Map<string, number>();
  for (const r of resultados) {
    if (r.ok) continue;
    const codigo = r.codigo ?? "erro";
    motivos.set(codigo, (motivos.get(codigo) ?? 0) + 1);
  }

  let removidos = 0;
  if (mortos.length) {
    const { data: baixas, error: erroLimpeza } = await caller.rpc(
      "deactivate_push_tokens" as never,
      { p_tokens: mortos } as never,
    );
    if (!erroLimpeza) removidos = (baixas as number) ?? 0;
  }

  const totalFalhas = [...motivos.values()].reduce((a, b) => a + b, 0);
  return {
    enviados,
    removidos,
    falhas: totalFalhas
      ? { quantidade: totalFalhas, motivo: [...motivos.keys()].join(", ") }
      : null,
  };
}

/** Envia um aviso de teste para os aparelhos do próprio usuário. */
export async function enviarTeste(caller: DB, userId: string) {
  if (!notificationTTL()) throw new AppError("Faça o teste em dia útil, das 9h às 18h.");
  const { data } = await caller.rpc("push_active_tokens" as never, {
    p_user: userId,
  } as never);
  const aparelhos = (data ?? []) as { token: string }[];

  if (!aparelhos.length) {
    throw new AppError(
      "Nenhum aparelho deste usuário está autorizado. Abra o sistema no celular e toque em “Ativar notificações”.",
    );
  }

  const cred = lerCredencial() ?? (await credencialDoBanco());
  if (!cred) {
    throw new AppError(
      "O envio de notificações ainda não está instalado: falta a conta de serviço do Firebase.",
    );
  }

  const resultados = await enviarFcm(
    cred,
    aparelhos.map((a) => a.token),
    "CarBlock — teste de notificação",
    "Se você está vendo isto, as notificações estão funcionando.",
    { url: "/tarefas", tipo: "teste" },
    "/tarefas",
  );

  return { enviados: resultados.filter((r) => r.ok).length, total: aparelhos.length };
}

/**
 * Aviso de teste do administrador.
 *
 * Nasceu de um pedido direto do dono: ele escolhe quem recebe (uma pessoa ou
 * todos) e por onde o aviso sai (celular, sistema ou os dois), e dispara na
 * hora — para provar que o caminho de cada um está funcionando.
 *
 * O texto vai igual para todos. o que muda é o destino.
 */
export async function enviarAvisoDeTeste(
  caller: DB,
  userId: string,
  input: {
    title: string;
    body: string;
    scope: "todos" | "um";
    target?: string | undefined;
    channels: ("push" | "web" | "email")[];
  },
): Promise<{
  id: string;
  recebedores: number;
  push: ResultadoEnvio | null;
  aviso_push?: string;
  sem_aparelho?: number;
}> {
  const { data: admin } = await caller.rpc("is_active_admin" as never, {
    _user_id: userId,
  } as never);
  if (admin !== true) throw new AppError("Acesso restrito a administradores.");

  const querCelular = input.channels.includes("push");

  // O aviso em si: grava, entrega no sino do sistema e manda e-mail.
  const { data, error } = await caller.rpc("send_admin_notice" as never, {
    p_title: input.title,
    p_body: input.body,
    p_scope: input.scope,
    p_target: input.scope === "um" ? (input.target ?? null) : null,
    p_channels: input.channels,
  } as never);
  if (error) throw new AppError(error.message);

  const resultado = data as unknown as { id: string; recebedores: number };

  if (!querCelular) {
    return { id: resultado.id, recebedores: resultado.recebedores, push: null };
  }

  if (!notificationTTL()) {
    return { id: resultado.id, recebedores: resultado.recebedores, push: null,
      aviso_push: "Aviso guardado para o próximo expediente." };
  }
  // Quantos dos escolhidos têm aparelho autorizado — para dizer a verdade.
  const { data: alvos } = await caller.rpc("notice_targets" as never);
  const lista = (alvos ?? []) as { id: string; aparelhos: number; nome: string }[];
  const escolhidos =
    input.scope === "todos" ? lista : lista.filter((a) => a.id === input.target);
  const comAparelho = escolhidos.filter((a) => a.aparelhos > 0).length;

  if (comAparelho === 0) {
    return {
      id: resultado.id,
      recebedores: resultado.recebedores,
      push: null,
      aviso_push:
        "Ninguém escolhido tem celular autorizado. O aviso saiu no sistema; para chegar no celular, a pessoa precisa tocar em “Ativar notificações”.",
    };
  }

  try {
    const push = await enviarParaTodos(
      caller,
      input.title,
      input.body,
      { url: "/painel", tipo: "aviso_admin" },
      input.scope === "um" ? (input.target ?? null) : null,
    );
    return {
      id: resultado.id,
      recebedores: resultado.recebedores,
      push,
      sem_aparelho: escolhidos.length - comAparelho,
    };
  } catch (e) {
    return {
      id: resultado.id,
      recebedores: resultado.recebedores,
      push: null,
      aviso_push:
        "O aviso saiu no sistema, mas o envio para o celular falhou: " +
        (e instanceof Error ? e.message : "erro"),
    };
  }
}
