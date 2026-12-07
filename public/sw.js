/*
 * Service worker do CarBlock Chips M2M.
 *
 * Estratégia conservadora: o app é autenticado e mostra dados de clientes.
 * Nada de resposta do Supabase ou de página autenticada entra em cache.
 * Só os arquivos estáticos do próprio app (ícones, manifest) são guardados,
 * para o ícone abrir rápido quando o celular está sem rede.
 */
const CACHE = "carblock-static-v1";
const ESTATICOS = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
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
