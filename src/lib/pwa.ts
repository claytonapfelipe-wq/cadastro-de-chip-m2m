/**
 * Registro do service worker do PWA.
 *
 * Só registra em produção e em contexto seguro (HTTPS ou localhost):
 * registrar em desenvolvimento atrapalha o hot reload.
 */
export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  if (window.location.protocol !== "https:" && window.location.hostname !== "localhost") return;

  const register = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Falha no registro não pode quebrar o app: o PWA continua funcionando
      // como site normal, apenas sem a instalação offline.
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

/**
 * Atualiza o selo do ícone do app (badge) com o número de conferências vencidas.
 *
 * Suporte: Android com o app instalado e iOS 16.4+ com o app na Tela de Início.
 * Onde não houver suporte, a chamada é ignorada em silêncio.
 */
export async function setAlertBadge(count: number): Promise<void> {
  if (typeof navigator === "undefined") return;
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (n?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (count > 0) await nav.setAppBadge?.(count);
    else await nav.clearAppBadge?.();
  } catch {
    // Sem suporte ao selo: não é erro.
  }
}
