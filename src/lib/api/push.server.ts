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

type AppFirebase = Awaited<ReturnType<typeof import('firebase-admin/app').initializeApp>>;
let cache: { app: AppFirebase; projeto: string } | null = null;

async function app(): Promise<AppFirebase> {
  const cred = lerCredencial() ?? (await credencialDoBanco());
  if (!cred) {
    throw new AppError(
      "O envio de notificações ainda não está instalado: falta a conta de serviço do Firebase nas variáveis do servidor.",
    );
  }
  if (cache?.projeto === cred.project_id) return cache.app;

  const { initializeApp, getApps, cert } = await import("firebase-admin/app");
  const existente = getApps()[0];
  const instancia: AppFirebase =
    (existente as AppFirebase | undefined) ??
    initializeApp({
      credential: cert({
        projectId: cred.project_id,
        clientEmail: cred.client_email,
        privateKey: cred.private_key,
      }),
    });
  cache = { app: instancia, projeto: cred.project_id };
  return instancia;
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
): Promise<ResultadoEnvio> {
  const { data, error } = await caller.rpc("push_active_tokens" as never, {} as never);
  if (error) throw new AppError("Não foi possível ler os aparelhos cadastrados.");

  const aparelhos = (data ?? []) as { id: string; token: string }[];
  const tokens = aparelhos.map((a) => a.token).filter(Boolean);
  if (!tokens.length) {
    return { enviados: 0, removidos: 0, falhas: null };
  }

  const { getMessaging } = await import("firebase-admin/messaging");
  const mensagem = {
    notification: { title: titulo, body: corpo },
    data: dados,
    webpush: {
      notification: {
        icon: "/icon-192.png",
        badge: "/icon-192.png",
      },
      fcmOptions: { link: dados["url"] ?? "/tarefas" },
    },
  };

  let enviados = 0;
  let removidos = 0;
  const motivos = new Map<string, number>();

  // O FCM aceita até 500 por chamada.
  for (let i = 0; i < tokens.length; i += 500) {
    const lote = tokens.slice(i, i + 500);
    const resposta = await getMessaging(await app()).sendEachForMulticast({
      ...mensagem,
      tokens: lote,
    });
    enviados += resposta.successCount;

    const mortos: string[] = [];
    resposta.responses.forEach((r, idx) => {
      if (r.success) return;
      const codigo = r.error?.code ?? "erro";
      motivos.set(codigo, (motivos.get(codigo) ?? 0) + 1);
      // token inválido ou aparelho que não existe mais: desativa
      if (
        codigo === "messaging/registration-token-not-registered" ||
        codigo === "messaging/invalid-registration-token" ||
        codigo === "messaging/invalid-argument"
      ) {
        mortos.push(lote[idx]!);
      }
    });

    if (mortos.length) {
      const { data: baixas, error: erroLimpeza } = await caller.rpc(
        "deactivate_push_tokens" as never,
        { p_tokens: mortos } as never,
      );
      if (!erroLimpeza) removidos += (baixas as number) ?? 0;
    }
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
  const { data } = await caller.rpc("push_active_tokens" as never, {
    p_user: userId,
  } as never);
  const aparelhos = (data ?? []) as { token: string }[];

  if (!aparelhos.length) {
    throw new AppError(
      "Nenhum aparelho deste usuário está autorizado. Abra o sistema no celular e toque em “Ativar notificações”.",
    );
  }

  const { getMessaging } = await import("firebase-admin/messaging");
  const resposta = await getMessaging(await app()).sendEachForMulticast({
    tokens: aparelhos.map((a) => a.token),
    notification: {
      title: "CarBlock — teste de notificação",
      body: "Se você está vendo isto, as notificações estão funcionando.",
    },
    webpush: {
      notification: { icon: "/icon-192.png" },
      fcmOptions: { link: "/tarefas" },
    },
  });

  return { enviados: resposta.successCount, total: aparelhos.length };
}
