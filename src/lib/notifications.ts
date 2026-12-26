/**
 * Notificações no aparelho com Firebase Cloud Messaging.
 *
 * O registro do aparelho acontece pelo FCM: o navegador recebe um token do
 * Firebase e é esse token que o servidor usa para disparar. Sem o Firebase
 * configurado, a tela diz o que falta em vez de falhar em silêncio.
 *
 * No iPhone as notificações só funcionam com o app instalado na Tela de
 * Início (iOS 16.4+). O sistema detecta e explica.
 */
import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { registerDeviceFn, unregisterDeviceFn } from "@/lib/api/settings.functions";

/** Motivo legível de por que a configuração não chegou ao navegador. */
export function diagnostico(): string {
  if (typeof window === "undefined") return "Fora do navegador.";
  if (!("serviceWorker" in navigator)) return "Este navegador não tem service worker.";
  if (!("Notification" in window)) return "Este navegador não tem a API de notificações.";
  const w = window as unknown as { __CARBLOCK_PUSH__?: { firebase?: Record<string, string> } };
  if (!w.__CARBLOCK_PUSH__) {
    return (
      "O servidor não entregou a configuração do Firebase nesta página. " +
      "O sistema vai buscá-la de novo ao ativar as notificações."
    );
  }
  const f = w.__CARBLOCK_PUSH__.firebase;
  if (!f) return "A configuração chegou vazia. Salve as chaves em Configurações › Aplicativo.";
  const faltando = ["apiKey", "projectId", "messagingSenderId", "appId", "vapidKey"].filter(
    (k) => !f[k],
  );
  if (faltando.length) return "Faltam estas chaves: " + faltando.join(", ") + ".";
  return "Configuração presente.";
}

export type EstadoNotificacao =
  | "indisponivel" // navegador não suporta
  | "nao_configurado" // servidor sem as chaves
  | "bloqueado" // usuário negou
  | "desligado" // ainda não pediu
  | "ligado";

export type ConfigPush = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
};

/** Configuração pública injetada pelo servidor no HTML. */
export function configNotificacao(): ConfigPush | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { __CARBLOCK_PUSH__?: { firebase: ConfigPush } };
  const c = w.__CARBLOCK_PUSH__?.firebase;
  if (!c?.apiKey || !c.projectId || !c.messagingSenderId || !c.vapidKey) return null;
  return c;
}

/**
 * Busca as chaves direto do sistema quando o HTML veio sem elas.
 *
 * O pacote inicial pode chegar vazio (é o que acontecia em produção: o
 * servidor mandava `null`). Em vez de mandar a pessoa recarregar, a página
 * pede as chaves de novo e guarda. São chaves públicas: não há segredo aqui.
 */
export async function carregarConfigSeFaltar(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (configNotificacao()) return true;
  const cfg = await buscarConfigAparte();
  if (!cfg) return false;
  const w = window as unknown as { __CARBLOCK_PUSH__?: { firebase?: ConfigPush } };
  w.__CARBLOCK_PUSH__ = { ...(w.__CARBLOCK_PUSH__ ?? {}), firebase: cfg };
  return !!configNotificacao();
}

/**
 * Pede as chaves públicas direto ao banco, do próprio navegador.
 *
 * É o caminho mais curto possível: o navegador já fala com o banco para tudo
 * (o endereço e a chave pública estão embutidos no app), e a chave do Firebase
 * web é pública por natureza — a mesma que qualquer site entrega no HTML.
 * Assim não dependemos de o servidor conseguir montá-la no pacote inicial.
 */
export async function buscarConfigAparte(): Promise<
  (ConfigPush & { motivo?: undefined }) | null
> {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await supabase.rpc("firebase_web_config" as never);
    if (error) throw new Error(error.message);
    const j = data as unknown as ConfigPush | null;
    if (!j?.apiKey || !j.vapidKey) return null;
    return j;
  } catch (e) {
    console.error("[push] não foi possível buscar as chaves agora:", e);
    return null;
  }
}

export function suportaNotificacao(): boolean {
  if (typeof window === "undefined") return false;
  return "serviceWorker" in navigator && "Notification" in window;
}

function app(): FirebaseApp {
  const cfg = configNotificacao();
  if (!cfg) throw new Error("Firebase não configurado.");
  const existente = getApps()[0];
  if (existente) return existente;
  return initializeApp({
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain,
    projectId: cfg.projectId,
    storageBucket: cfg.storageBucket,
    messagingSenderId: cfg.messagingSenderId,
    appId: cfg.appId,
  });
}

/** O token do FCM fica guardado localmente para não recriar a cada visita. */
const CHAVE_TOKEN = "carblock:fcm-token";

export function tokenGuardado(): string | null {
  try {
    return localStorage.getItem(CHAVE_TOKEN);
  } catch {
    return null;
  }
}

export async function estadoAtual(): Promise<EstadoNotificacao> {
  if (!suportaNotificacao()) return "indisponivel";
  if (!configNotificacao()) await carregarConfigSeFaltar();
  if (!configNotificacao()) return "nao_configurado";
  if (typeof Notification !== "undefined" && Notification.permission === "denied") return "bloqueado";

  try {
    if (!(await isSupported())) return "indisponivel";
  } catch {
    return "indisponivel";
  }

  return Notification.permission === "granted" && tokenGuardado() ? "ligado" : "desligado";
}

/**
 * Pede permissão, pega o token do FCM e registra o aparelho no sistema.
 * Lança erro com a causa em português quando algo falha.
 */
export async function ativarNotificacoes(pedirPermissao = true): Promise<{
  token: string;
  platform: "web" | "android" | "ios";
}> {
  if (!suportaNotificacao()) {
    throw new Error(
      "Este navegador não permite notificações. No iPhone, instale o app na Tela de Início primeiro.",
    );
  }
  // Preserva o gesto do usuário antes das consultas de configuração e suporte.
  const atual = Notification.permission;
  const permissao = pedirPermissao && atual === "default"
    ? await Notification.requestPermission()
    : atual;
  if (permissao !== "granted") {
    throw new Error(permissao === "denied"
      ? "Notificações bloqueadas. Permita os avisos nas configurações do site."
      : "Permissão necessária. Escolha Permitir no aviso do navegador.");
  }
  let cfg = configNotificacao();
  if (!cfg) {
    await carregarConfigSeFaltar();
    cfg = configNotificacao();
  }
  if (!cfg) {
    throw new Error(
      "Não foi possível ativar: o sistema não encontrou as chaves do Firebase. " +
        "Confira em Configurações › Aplicativo se estão salvas.",
    );
  }
  if (!(await isSupported())) {
    throw new Error("Este navegador não suporta as notificações do Firebase.");
  }

  // O service worker precisa estar registrado antes de pedir o token.
  // update() busca a versão nova: o arquivo carrega o Firebase agora, e sem
  // isso o aparelho continuaria com o service worker antigo, que não exibia
  // o aviso com o app fechado.
  const registro = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  if (pedirPermissao) await registro.update().catch(() => undefined);
  await navigator.serviceWorker.ready;

  const token = await getToken(getMessaging(app()), {
    vapidKey: cfg.vapidKey,
    serviceWorkerRegistration: registro,
  });
  if (!token) {
    throw new Error(
      "O Firebase não devolveu o token do aparelho. Confira a chave VAPID em Configurações do projeto › Cloud Messaging.",
    );
  }

  const plataforma: "web" | "android" | "ios" = /android/i.test(navigator.userAgent)
    ? "android"
    : /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? "ios"
      : "web";

  const registered = await registerDeviceFn({
    data: { token, platform: plataforma, userAgent: navigator.userAgent.slice(0, 300) },
  });

  if (!registered) throw new Error("O servidor não confirmou o aparelho.");

  try {
    localStorage.setItem(CHAVE_TOKEN, token);
  } catch {
    /* modo privado: o token vale só nesta sessão */
  }

  return { token, platform: plataforma };
}

export async function desativarNotificacoes(): Promise<void> {
  const token = tokenGuardado();
  try {
    localStorage.removeItem(CHAVE_TOKEN);
  } catch {
    /* ignora */
  }

  // Cancela o token no Firebase e avisa o sistema para parar de enviar.
  try {
    const { deleteToken } = await import("firebase/messaging");
    if (configNotificacao()) await deleteToken(getMessaging(app()));
  } catch {
    /* sem Firebase ou offline: o registro local já saiu */
  }

  if (token) await unregisterDeviceFn({ data: { token, platform: "web" } });
}

/**
 * Avisa o app quando uma notificação chega com a aba aberta.
 * O service worker cuida do caso em que a aba está fechada.
 */
export async function escutarNotificacoes(
  aoReceber: (titulo: string, corpo: string) => void,
): Promise<() => void> {
  if (!configNotificacao() || !(await isSupported())) return () => undefined;
  return onMessage(getMessaging(app()), (payload) => {
    aoReceber(payload.notification?.title ?? "CarBlock", payload.notification?.body ?? "");
  });
}
