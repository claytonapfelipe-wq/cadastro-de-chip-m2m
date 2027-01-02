import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { installCapture } from "@/lib/install-guide";
import { registerServiceWorker } from "@/lib/pwa";
import { useMarca } from "@/lib/use-marca";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo deu errado. Tente novamente ou volte ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Cadastro de Chips M2M | CarBlock" },
      { name: "description", content: "Sistema interno CarBlock Rastreadores." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Cadastro de Chips M2M | CarBlock" },
      { property: "og:description", content: "Sistema interno CarBlock Rastreadores." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "theme-color", content: "#111827" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Chip Carblock" },
      { name: "application-name", content: "Chip Carblock" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "apple-touch-icon", sizes: "192x192", href: "/icon-192.png" },
    ],
  }),
  // Configuração pública do Firebase para o navegador. Só entra o que é
  // público por natureza (apiKey do app web, projeto, senderId, vapidKey);
  // nenhuma chave privada de servidor passa por aqui.
  //
  // Duas leituras públicas, feitas juntas no servidor: as chaves do push e a
  // marca (nome, cores e imagens). A marca indo no HTML evita a piscada da
  // cor antiga antes da consulta chegar.
  loader: async () => {
    const { pushConfig, marcaConfig } = await import("@/lib/api/settings.server");
    const [push, marca] = await Promise.all([
      pushConfig().catch((e: unknown) => {
        // Nunca derruba a página por causa do push: a própria tela de
        // configurações busca as chaves de novo quando precisar.
        console.error("[push] pacote inicial falhou:", e instanceof Error ? e.message : e);
        return null;
      }),
      marcaConfig().catch((e: unknown) => {
        console.error("[marca] pacote inicial falhou:", e instanceof Error ? e.message : e);
        return null;
      }),
    ]);
    return { push, marca };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // Configuração de push lida no servidor e entregue ao navegador.
  // Vai como JSON no HTML; sem as chaves, sai vazio e o botão explica o que falta.
  const ctx = Route.useRouteContext?.() as { push?: unknown; marca?: unknown } | undefined;
  const pushJson = JSON.stringify(ctx?.push ?? null).replace(/</g, "\\u003c");
  // A marca vai junto: é ela que pinta o menu e os botões na primeira pintura.
  const marcaJson = JSON.stringify(ctx?.marca ?? null).replace(/</g, "\\u003c");

  return (
    <html lang="pt-BR">
      <head>
        <script dangerouslySetInnerHTML={{ __html: installCapture }} />
        <HeadContent />
        <script
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: `window.__CARBLOCK_PUSH__=${pushJson}` }}
        />
        <script dangerouslySetInnerHTML={{ __html: `window.__CARBLOCK_MARCA__=${marcaJson}` }} />
        {/*
          A marca aplicada na visita anterior, escrita ANTES do corpo pintar.
          É o que evita a piscada da cor padrão: sem isso o menu apareceria
          na cor antiga por um instante e só depois trocaria.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var m=JSON.parse(localStorage.getItem("carblock-marca-css")||"null");if(m&&m.css){var s=document.createElement("style");s.id="carblock-marca";s.textContent=m.css;document.head.appendChild(s);}if(m&&m.favicon){document.addEventListener("DOMContentLoaded",function(){var l=document.querySelector('link[rel="icon"]');if(l)l.href=m.favicon;});}}catch(e){}`,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    registerServiceWorker();
  }, []);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event === "SIGNED_OUT") queryClient.clear();
      else queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <AplicarMarcaDaEmpresa />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}

/**
 * Aplica a marca em qualquer tela: login, painel, tudo.
 *
 * Precisa ficar DENTRO do QueryClientProvider — ele usa o cache de consultas.
 * Chamado no RootComponent, fora do provider, a página inteira quebrava com
 * "No QueryClient set". Como não desenha nada, basta ser um componente.
 */
function AplicarMarcaDaEmpresa() {
  useMarca();
  return null;
}
