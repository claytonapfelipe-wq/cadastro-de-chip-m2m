import { createFileRoute } from "@tanstack/react-router";
import { PainelEstoque } from "@/components/app/EstoquePage";

export const Route = createFileRoute("/_authenticated/estoque")({
  component: Estoque,
  head: () => ({ meta: [{ title: "Estoque | Carblock Rastreadores" }] }),
});

function Estoque() {
  return <PainelEstoque />;
}
