import { createFileRoute } from "@tanstack/react-router";
import { Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/revendedores")({
  component: RevendedoresPage,
});

function RevendedoresPage() {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">Revendedores</h1>
        <Badge variant="outline">Em breve</Badge>
      </div>
      <section className="rounded-lg border bg-card p-8 text-center">
        <Store className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
        <h2 className="text-xl font-semibold">Módulo em desenvolvimento</h2>
        <p className="mt-2 text-muted-foreground">Estamos trabalhando nesta funcionalidade. Em breve, novos recursos estarão disponíveis.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {["Dados", "Quantidades", "Preços", "Chips", "Módulos", "Faturamento", "Histórico"].map(label => <span key={label} className="rounded-md border px-3 py-2 text-sm text-muted-foreground">{label}</span>)}
        </div>
      </section>
    </div>
  );
}
