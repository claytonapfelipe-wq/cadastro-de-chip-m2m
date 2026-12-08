import { describe, expect, it, beforeEach, vi } from "vitest";

/**
 * O navegador não tem Firebase nem service worker no ambiente de teste:
 * aqui fixamos as decisões de estado, que é onde mora o erro silencioso.
 */
const store = new Map<string, string>();

// O Firebase não roda no ambiente de teste: simulamos as três funções usadas.
vi.mock("firebase/messaging", () => ({
  isSupported: async () => true,
  getMessaging: () => ({}),
  getToken: async () => "token-do-aparelho",
  deleteToken: async () => undefined,
  onMessage: () => () => undefined,
}));
vi.mock("firebase/app", () => ({
  initializeApp: () => ({}),
  getApps: () => [],
}));
// Sem rede no teste: a busca direta no banco é simulada.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async () => ({ data: null, error: null }) },
}));

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  // o código checa "serviceWorker" in navigator e "Notification" in window
  vi.stubGlobal("navigator", { serviceWorker: {}, userAgent: "Mozilla/5.0" });
  vi.stubGlobal("window", { Notification: {} });
});

async function carregar(config: unknown, permissao = "default") {
  vi.stubGlobal("navigator", {
    serviceWorker: {},
    userAgent: "Mozilla/5.0 (Linux; Android 14)",
  });
  const w = globalThis as unknown as { window: Record<string, unknown> };
  w.window = { Notification: { permission: permissao }, __CARBLOCK_PUSH__: config };
  vi.stubGlobal("Notification", { permission: permissao, requestPermission: async () => permissao });
  vi.resetModules();
  return import("@/lib/notifications");
}

describe("estado das notificações", () => {
  it("diz que não está configurado quando o servidor não mandou chave", async () => {
    const n = await carregar(null);
    expect(await n.estadoAtual()).toBe("nao_configurado");
  });

  it("diz que está bloqueado quando o usuário negou", async () => {
    const n = await carregar({ firebase: { apiKey: "a", projectId: "p", messagingSenderId: "1", appId: "x", vapidKey: "B" } }, "denied");
    expect(await n.estadoAtual()).toBe("bloqueado");
  });

  it("sem token guardado, está desligado", async () => {
    const n = await carregar({ firebase: { apiKey: "a", projectId: "p", messagingSenderId: "1", appId: "x", vapidKey: "B" } }, "default");
    expect(await n.estadoAtual()).not.toBe("ligado");
  });

  it("com token guardado, está ligado", async () => {
    store.set("carblock:fcm-token", "token-do-aparelho");
    const n = await carregar({ firebase: { apiKey: "a", projectId: "p", messagingSenderId: "1", appId: "x", vapidKey: "B" } }, "granted");
    expect(await n.estadoAtual()).toBe("ligado");
  });

  it("sem as quatro chaves obrigatórias, a configuracao e nula", async () => {
    const n = await carregar({ firebase: { apiKey: "a", projectId: "p", vapidKey: "B" } });
    expect(n.configNotificacao()).toBeNull();
  });
});
