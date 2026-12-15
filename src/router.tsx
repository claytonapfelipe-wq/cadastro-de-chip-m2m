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
        // Sincronizacao sempre ativa enquanto a equipe trabalha (pedido do
        // dono, 15/12/2026): se a pessoa saiu da aba e voltou, o dado pode
        // ter mudado por outro colaborador. Ao voltar o foco, atualiza — mas
        // so o que ja passou dos 30s, entao nao vira ida ao servidor a cada
        // clique na janela.
        refetchOnWindowFocus: true,
        refetchIntervalInBackground: false,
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
