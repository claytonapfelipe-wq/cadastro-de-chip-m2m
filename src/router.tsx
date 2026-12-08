import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Dados que acabaram de chegar valem por 30s: voltar a uma tela ja
        // visitada nao refaz a busca nem mostra "carregando" de novo.
        staleTime: 30_000,
        // Nao recarrega tudo so porque a janela ganhou foco: num sistema que
        // fica aberto o dia todo, isso gerava idas constantes ao servidor.
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
