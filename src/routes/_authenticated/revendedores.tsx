import { ResellerMonth } from "@/components/app/ResellerMonth";
import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Casca das rotas de revendedor.
 *
 * A lista fica em `revendedores/index.tsx` e o cadastro de cada um em
 * `revendedores/$id.tsx`. Esta rota só existe para as duas conviverem: sem o
 * `<Outlet />` aqui, clicar em "Abrir" trocava a URL mas a página do
 * revendedor não tinha onde aparecer — o clique parecia não fazer nada.
 */
export const Route = createFileRoute("/_authenticated/revendedores")({
  component: () => <ResellerMonth><Outlet /></ResellerMonth>,
});
