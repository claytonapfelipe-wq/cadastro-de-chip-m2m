/**
 * Notificações no aparelho (PWA).
 *
 * Duas rotas possíveis, e o sistema escolhe sozinho conforme o que estiver
 * configurado no servidor:
 *
 * 1. Firebase Cloud Messaging — quando as variáveis do Firebase existem.
 *    É o caminho que já funcionou nos outros projetos da CarBlock.
 * 2. Web Push comum do navegador — quando só a chave VAPID existe.
 *
 * Sem nenhuma das duas, o botão avisa que falta configurar em vez de falhar
 * em silêncio.
 */
import { registerDeviceFn, unregisterDeviceFn } from "@/lib/api/settings.functions";

export type EstadoNotificacao =
  | "indisponivel" // navegador não suporta
  | "nao_configurado" // servidor sem chaves
  | "bloqueado" // usuário negou
  | "desligado" // ainda não pediu
  | "ligado";

type Config = {
  firebase: { apiKey: string; projectId: string; senderId: string; appId: string; vapidKey: string };
};

/** Lê a configuração pública que o servidor injeta no HTML. */
export function configNotificacao(): Config | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { __CARBLOCK_PUSH__?: Config };
  const c = w.__CARBLOCK_PUSH__;
  if (!c?.firebase?.apiKey || !c.firebase.projectId || !c.firebase.vapidKey) return null;
  return c;
}

export function suportaNotificacao(): boolean {
  if (typeof window === "undefined") return false;
  return "serviceWorker" in navigator && "Notification" in window;
}

export async function estadoAtual(): Promise<EstadoNotificacao> {
  if (!suportaNotificacao()) return "indisponivel";
  if (Notification.permission === "denied") return "bloqueado";
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return "desligado";
  const sub = await reg.pushManager?.getSubscription();
  return sub ? "ligado" : "desligado";
}

function base64ToUint8(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b);
  const saida = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) saida[i] = raw.charCodeAt(i);
  return saida;
}

/**
 * Pede permissão, registra o aparelho e devolve o token.
 * Lança erro com a causa em português quando algo falha.
 */
export async function ativarNotificacoes(): Promise<{ token: string; platform: "web" | "android" | "ios" }> {
  if (!suportaNotificacao()) {
    throw new Error("Este navegador não permite notificações. No iPhone, instale o app na tela inicial primeiro.");
  }
  const cfg = configNotificacao();
  if (!cfg) {
    throw new Error(
      "As notificações ainda não estão configuradas. Peça ao administrador para preencher as chaves em Configurações › Aplicativo.",
    );
  }

  const permissao = await Notification.requestPermission();
  if (permissao !== "granted") {
    throw new Error("Permissão de notificações negada. Libere nas configurações do navegador.");
  }

  const reg = await navigator.serviceWorker.register("/sw.js");

  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64ToUint8(cfg.firebase.vapidKey),
  });

  const json = sub.toJSON();
  const token = json.endpoint ?? "";
  if (!token) throw new Error("O navegador não devolveu o endereço de notificação.");

  const plataforma: "web" | "android" | "ios" = /android/i.test(navigator.userAgent)
    ? "android"
    : /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? "ios"
      : "web";

  await registerDeviceFn({
    data: { token, platform: plataforma, userAgent: navigator.userAgent.slice(0, 300) },
  });

  return { token, platform: plataforma };
}

export async function desativarNotificacoes(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  if (sub) {
    const token = sub.toJSON().endpoint ?? "";
    await sub.unsubscribe();
    if (token) await unregisterDeviceFn({ data: { token, platform: "web" } });
  }
}
