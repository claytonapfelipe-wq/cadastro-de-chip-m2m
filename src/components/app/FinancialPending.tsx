import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, RefreshCw } from "lucide-react";
import { financialPendingFn } from "@/lib/api/dashboard-indicadores.functions";
import { financialTitles, type FinancialFilter } from "@/lib/financial-lines";
import { Button } from "@/components/ui/button";

export function FinancialPending({ open }: { open: (group: FinancialFilter["group"]) => void }) {
  const load = useServerFn(financialPendingFn);
  const q = useQuery({
    queryKey: ["dashboard-indicadores", "pending"],
    queryFn: () => load(),
    refetchInterval: 60000,
  });
  return (
    <section
      id="pendencias-financeiras"
      className="scroll-mt-24 space-y-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-lg">Central de pendências financeiras</h2>
        <Button variant="outline" size="sm" disabled={q.isFetching} onClick={() => q.refetch()}>
          <RefreshCw className="mr-2 size-4" />
          Atualizar
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Linhas ativas · escolha uma lista para conferir e corrigir. Uma linha pode aparecer em
        várias categorias.
      </p>
      {q.isError ? (
        <p role="alert">Não foi possível conferir as pendências. Tente atualizar.</p>
      ) : q.isPending ? (
        <p>Conferindo cadastros…</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {q.data.map(({ group, count }) => (
            <button
              key={group}
              type="button"
              disabled={!count}
              onClick={() => open(group)}
              className="flex flex-col justify-between gap-2 rounded-lg border p-3 text-left text-sm enabled:hover:border-primary enabled:hover:bg-primary/5 disabled:text-muted-foreground"
            >
              <span>
                {group === "custoAtivo"
                  ? "Custo ausente ou zerado"
                  : group === "mensalidades"
                    ? "Cliente sem mensalidade"
                    : financialTitles[group]}
              </span>
              <span className="flex w-full items-center justify-between">
                <strong className="text-xl tabular-nums">{count.toLocaleString("pt-BR")}</strong>
                {count > 0 ? (
                  <ArrowRight className="size-4 text-primary" />
                ) : (
                  <span className="text-xs">Em dia</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Confirme o titular antes de vincular. Linhas em estoque podem permanecer livres. O repasse
        dos revendedores é definido no contrato.
      </p>
    </section>
  );
}
