import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { can } from "@/lib/user-rules";

/**
 * Casca das rotas de Configurações.
 *
 * As abas ficam em `configuracoes/index.tsx` e a tela de e-mail em
 * `configuracoes/email.tsx`. Sem o `<Outlet />` aqui, o botão "Abrir
 * configuração de e-mail" trocava a URL e a tela não aparecia — mesmo defeito
 * que o botão "Abrir" dos revendedores tinha.
 */
export const Route = createFileRoute("/_authenticated/configuracoes")({
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "configuracoes.gerenciar")) throw redirect({ to: "/painel" });
  },
  component: () => <Outlet />,
});
