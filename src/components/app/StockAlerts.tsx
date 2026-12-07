import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Bell, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  ackStockAlertFn,
  supplierStockSummaryFn,
  unackStockAlertFn,
} from "@/lib/api/suppliers.functions";
import { stockAlertMessage } from "@/lib/supplier-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

/**
 * Avisos de estoque baixo.
 *
 * Cada fornecedor decide se quer o aviso e o seu mínimo: quem não ligou nunca
 * aparece. Conta só chips livres (sem cliente, sem revendedor, não cancelados).
 *
 * O aviso some quando alguém confirma que foi resolvido. A confirmação é
 * gravada no banco com o estoque daquele momento: se depois o estoque cair
 * abaixo disso, ou o mínimo mudar, o aviso volta sozinho.
 */
function useStockAlerts() {
  const resumo = useServerFn(supplierStockSummaryFn);
  const ack = useServerFn(ackStockAlertFn);
  const unack = useServerFn(unackStockAlertFn);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["stock-summary"],
    queryFn: () => resumo(),
    refetchOnMount: "always",
    refetchInterval: 120000,
    staleTime: 30000,
  });

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["stock-summary"] });
  };

  const marcar = useMutation({
    mutationFn: (id: string) => ack({ data: { id } }),
    onSuccess: () => {
      toast.success("Alerta marcado como resolvido.");
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível confirmar."),
  });

  const reabrir = useMutation({
    mutationFn: (id: string) => unack({ data: { id } }),
    onSuccess: () => {
      toast.success("Alerta reaberto.");
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível reabrir."),
  });

  return {
    alerts: q.data?.alerts ?? [],
    acknowledged: q.data?.acknowledged ?? [],
    isPending: q.isPending,
    marcar,
    reabrir,
  };
}

/** Sino do cabeçalho: contador de avisos ativos e a lista ao abrir. */
export function StockAlertBell() {
  const [open, setOpen] = useState(false);
  const { alerts, acknowledged, isPending, marcar, reabrir } = useStockAlerts();

  if (isPending) return null;

  const total = alerts.length;

  return (
    <div className="relative">
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={
          total === 0
            ? "Avisos de estoque: nenhum"
            : `Avisos de estoque: ${total} pendente(s)`
        }
        className="relative"
      >
        <Bell className="h-4 w-4" />
        {total > 0 && (
          <Badge
            variant="destructive"
            className="ml-1.5 h-5 min-w-5 justify-center px-1 tabular-nums"
          >
            {total}
          </Badge>
        )}
      </Button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-lg border bg-card p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Estoque dos fornecedores</p>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Fechar
            </Button>
          </div>

          {total === 0 && acknowledged.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nenhum aviso de estoque.
            </p>
          )}

          {total > 0 && (
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.id} className="rounded-md border border-destructive/40 p-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{a.company_name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {a.stock} {a.stock === 1 ? "chip livre" : "chips livres"} · mínimo{" "}
                        {a.min_stock}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={marcar.isPending}
                      onClick={() => marcar.mutate(a.id)}
                    >
                      {marcar.isPending ? (
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="mr-1 h-3 w-3" />
                      )}
                      Resolvido
                    </Button>
                    <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
                      <Link to="/fornecedores" search={{}} onClick={() => setOpen(false)}>
                        Abrir fornecedor
                      </Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {acknowledged.length > 0 && (
            <div className="mt-3 border-t pt-2">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Confirmados como resolvidos
              </p>
              <ul className="space-y-1">
                {acknowledged.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 text-xs">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{a.company_name}</span>
                      {a.acknowledged_by_name && (
                        <span className="text-muted-foreground">
                          {" "}
                          · por {a.acknowledged_by_name}
                          {a.acknowledged_at ? ` em ${formatDateTimeBR(a.acknowledged_at)}` : ""}
                        </span>
                      )}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 shrink-0 px-1 text-[11px]"
                      disabled={reabrir.isPending}
                      onClick={() => reabrir.mutate(a.id)}
                      title="O aviso volta a aparecer"
                    >
                      Reabrir
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Faixa do Dashboard: só o que ainda não foi confirmado. */
export function StockAlerts() {
  const { alerts, isPending, marcar } = useStockAlerts();
  if (isPending || alerts.length === 0) return null;

  return (
    <Alert variant="destructive" role="status" aria-live="polite">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>
        {alerts.length === 1
          ? "Estoque baixo em 1 fornecedor"
          : `Estoque baixo em ${alerts.length} fornecedores`}
      </AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {alerts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="flex-1">{stockAlertMessage(a)}</span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={marcar.isPending}
                onClick={() => marcar.mutate(a.id)}
              >
                <Check className="mr-1 h-3 w-3" />
                Resolvido
              </Button>
            </li>
          ))}
        </ul>
        <Link to="/fornecedores" search={{}} className="mt-2 inline-block text-sm underline">
          Ver fornecedores e ajustar o aviso
        </Link>
      </AlertDescription>
    </Alert>
  );
}
