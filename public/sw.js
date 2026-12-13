/*
 * Service worker do CarBlock Chips M2M.
 *
 * Estratégia conservadora: o app é autenticado e mostra dados de clientes.
 * Nada de resposta do Supabase ou de página autenticada entra em cache.
 * Só os arquivos estáticos do próprio app (ícones, manifest) são guardados,
 * para o ícone abrir rápido quando o celular está sem rede.
 *
 * Notificações: o Firebase Cloud Messaging só consegue exibir um aviso com o
 * app fechado se este arquivo carregar o SDK do Firebase. Sem isso o envio
 * era aceito pelo Firebase (o servidor recebia "sucesso"), mas o aviso nunca
 * aparecia no aparelho — era o sintoma de "ativou e não chega nada".
 */
const CACHE = "carblock-static-v3";
const ESTATICOS = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ESTATICOS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((chaves) =>
        Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const req = evento.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Só trato o que é do próprio app.
  if (url.origin !== self.location.origin) return;

  // Dados e autenticação passam direto: nunca em cache.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_serverFn")) return;

  // Estáticos conhecidos: cache primeiro, rede como reserva.
  if (ESTATICOS.includes(url.pathname)) {
    evento.respondWith(
      caches.match(req).then((emCache) => emCache ?? fetch(req)),
    );
  }
});

/* ------------------------------------------------------------------
 * Firebase Cloud Messaging
 *
 * As chaves do aplicativo web são públicas (as mesmas que qualquer site
 * entrega no HTML). Aqui elas vêm do próprio sistema, para não ficarem
 * presas no código: se o administrador trocar as chaves na tela, o aviso
 * passa a usar as novas sem ninguém mexer aqui.
 * ---------------------------------------------------------------- */
const SUPABASE = "https://zebkdaihkkcjikndaduo.supabase.co";
const SUPABASE_KEY = "sb_publishable_v7vV4k6Wzc1penDAIcGVQQ_2fDRMekw";

let configFirebase = null;
let pronto = null;

async function lerConfig() {
  if (configFirebase) return configFirebase;
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/firebase_web_config`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!r.ok) throw new Error("sem configuração: " + r.status);
  const j = await r.json();
  if (!j || !j.apiKey || !j.messagingSenderId || !j.appId) {
    throw new Error("configuração incompleta");
  }
  configFirebase = j;
  return j;
}

/** Carrega o SDK do Firebase uma vez e inicializa o app. */
function preparar() {
  if (pronto) return pronto;
  pronto = (async () => {
    importScripts("https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js");
    importScripts("https://www.gstatic.com/firebasejs/10.12.5/firebase-messaging-compat.js");
    const cfg = await lerConfig();
    if (!self.firebase.apps.length) self.firebase.initializeApp(cfg);
    const messaging = self.firebase.messaging();
    messaging.onBackgroundMessage((payload) => {
      const n = (payload && payload.notification) || {};
      const d = (payload && payload.data) || {};
      const titulo = n.title || d.title || "CarBlock Rastreadores";
      const corpo = n.body || d.body || "Você tem uma nova tarefa.";
      self.registration.showNotification(titulo, {
        body: corpo,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: "carblock",
        // Toque do sistema e vibração: é o que faz o celular "chamar" a pessoa
        // com o app fechado, inclusive no PWA instalado.
        vibrate: [120, 60, 120],
        silent: false,
        requireInteraction: false,
        data: { url: d.url || "/painel" },
      });
    });
    return true;
  })().catch((e) => {
    console.error("[sw] Firebase não iniciou:", e && e.message);
    pronto = null;
    return false;
  });
  return pronto;
}

/* Tenta preparar assim que o service worker acorda. */
preparar();

/* ------------------------------------------------------------------
 * Aviso recebido com o app fechado ou em segundo plano.
 *
 * Este tratador é a rede de segurança: se o SDK do Firebase não carregar
 * (sem internet no primeiro acesso, por exemplo) e o corpo vier em JSON
 * simples, ainda assim o aviso aparece.
 * ---------------------------------------------------------------- */
self.addEventListener("push", (evento) => {
  let dados = { title: "CarBlock", body: "Você tem uma nova tarefa.", url: "/tarefas" };
  try {
    if (evento.data) dados = { ...dados, ...evento.data.json() };
  } catch {
    /* corpo não-JSON (payload do FCM já tratado acima): usa o padrão */
  }

  evento.waitUntil(
    self.registration.showNotification(dados.title, {
      body: dados.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: dados.url },
      tag: dados.tag || "carblock",
    }),
  );
});

/* Ao tocar na notificação, abre o sistema na tela certa. */
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = (evento.notification.data && evento.notification.data.url) || "/tarefas";
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((lista) => {
      for (const c of lista) {
        if (c.url.includes(self.location.origin) && "focus" in c) {
          c.navigate(destino);
          return c.focus();
        }
      }
      return self.clients.openWindow(destino);
    }),
  );
});
