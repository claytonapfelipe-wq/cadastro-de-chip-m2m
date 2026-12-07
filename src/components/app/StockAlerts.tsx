import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { AlertTriangle } from "lucide-react";
import { supplierStockSummaryFn } from "@/lib/api/suppliers.functions";
import { stockAlertMessage } from "@/lib/supplier-rules";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * Aviso de estoque baixo na entrada do sistema.
 *
 * Cada fornecedor decide se quer o aviso e o seu mínimo: quem não ligou nunca
 * aparece aqui. O nome do fornecedor e o número vêm do banco, que conta apenas
 * os chips livres (sem cliente e sem revendedor, e não cancelados).
 */
export function StockAlerts() {
  const resumo = useServerFn(supplierStockSummaryFn);
  const q = useQuery({
    queryKey: ["stock-summary"],
    queryFn: () => resumo(),
    refetchOnMount: "always",
    refetchInterval: 120000,
    staleTime: 30000,
  });

  if (q.isPending || q.isError) return null;
  const alerts = q.data?.alerts ?? [];
  if (alerts.length === 0) return null;

  return (
    <Alert variant="destructive" role="status" aria-live="polite">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>
        {alerts.length === 1
          ? "Estoque baixo em 1 fornecedor"
          : `Estoque baixo em ${alerts.length} fornecedores`}
      </AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-0.5">
          {alerts.map((a) => (
            <li key={a.id} className="tabular-nums">
              {stockAlertMessage(a)}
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
