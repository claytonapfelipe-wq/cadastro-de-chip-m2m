/*
 * Service worker do CarBlock Chips M2M.
 *
 * Estratégia conservadora: o app é autenticado e mostra dados de clientes.
 * Nada de resposta do Supabase ou de página autenticada entra em cache.
 * Só os arquivos estáticos do próprio app (ícones, manifest) são guardados,
 * para o ícone abrir rápido quando o celular está sem rede.
 *
 * Notificações: o Firebase Cloud Messaging só consegue exibir um aviso com o
 * app fechado se houver um receptor de push ativo. Sem isso o envio
 * era aceito pelo Firebase (o servidor recebia "sucesso"), mas o aviso nunca
 * aparecia no aparelho — era o sintoma de "ativou e não chega nada".
 */
const CACHE = "carblock-static-v5";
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
      .then((chaves) => Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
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
    evento.respondWith(caches.match(req).then((emCache) => emCache ?? fetch(req)));
  }
});

// Um único receptor Web Push para o JSON do FCM e mensagens simples.
function rotaInterna(valor) {
  try {
    const url = new URL(valor || "/tarefas", self.location.origin);
    if (url.origin === self.location.origin && !url.pathname.startsWith("//"))
      return url.pathname + url.search + url.hash;
  } catch {}
  return "/tarefas";
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }
  if (!payload) return;
  const data = payload.data || payload;
  if (data.expiresAt && Date.now() >= Number(data.expiresAt)) return;
  const notice = payload.notification || data;
  const url = rotaInterna(data.url || payload.fcmOptions?.link);
  const privateReminder = data.tipo === "reminder";
  const title = privateReminder && url === "/reativacao" ? "Chip Carblock" : privateReminder ? "CarBlock" : notice.title || "CarBlock";
  const body = privateReminder
    ? url === "/painel" ? "Confira os avisos no sistema." : url === "/agenda"
      ? "Confira sua agenda."
      : url === "/reativacao" ? "Reativação pendente. Confira se a linha já está ativa." : "Confira suas tarefas da equipe."
    : notice.body || "Você tem um novo aviso.";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const active = windows.filter((c) => c.visibilityState === "visible");
      if (active.length && payload.from && !privateReminder) {
        for (const client of active)
          client.postMessage({
            ...payload,
            isFirebaseMessaging: true,
            messageType: "push-received",
          });
        return;
      }
      await self.registration.showNotification(title, {
        body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url },
        tag: privateReminder ? "reminder" + url : data.tag || data.tipo || "carblock",
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = rotaInterna(event.notification.data?.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Não substitua formulários abertos em outras telas.
      const destino = new URL(path, self.location.origin).href;
      for (const client of windows) {
        if (client.url !== destino) continue;
        try {
          return await client.focus();
        } catch {
          // A aba pode ter fechado desde matchAll.
        }
      }
      return self.clients.openWindow(path);
    })(),
  );
});
