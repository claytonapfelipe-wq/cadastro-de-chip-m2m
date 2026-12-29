import { formatBRL } from "@/lib/reseller-calculator";
import { reviewTotals, type Review } from "@/lib/reseller-review";
const names = {
  em_cancelamento: "Cancelamento solicitado",
  cancelado: "Cancelamento concluído",
  reativacao_solicitada: "Reativação solicitada",
  ativo: "Reativação concluída",
};
const sources = {
  invoice: "Fatura registrada",
  count: "Contagem salva",
  estimate: "Previsão de fechamento",
};
export function ResellerReview({ data: r }: { data: Review }) {
  const s = reviewTotals(r);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Conferência do mês</h4>
        <span>
          {sources[r.source]} · <strong>{formatBRL(r.total)}</strong>
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-muted p-3">
          <strong>Cancelamentos concluídos · {s.cancelled}</strong>
          <p>Taxas no fechamento · {formatBRL(r.cancellation)}</p>
        </div>
        <div className="rounded-lg bg-muted p-3">
          <strong>Reativações concluídas · {s.resumed}</strong>
          <p>Taxas internas · {s.fees === null ? "Valor incompleto" : formatBRL(s.fees)}</p>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        As conclusões seguem o histórico do mês. O fechamento pode usar a data do pedido de
        cancelamento. As taxas de reativação ficam fora do total.
      </p>
      {r.pendingCancel + r.pendingResume > 0 && (
        <p className="rounded-lg border border-amber-400 p-2">
          Pendentes agora · {r.pendingCancel} em cancelamento e {r.pendingResume} em reativação.
          Confira a aba Chips.
        </p>
      )}
      {r.events.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            Movimentos registrados ({r.events.length})
          </summary>
          <ul className="max-h-60 divide-y overflow-y-auto">
            {r.events.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {e.day.split("-").reverse().join("/")} · {e.line}
                </span>
                <span>
                  {names[e.state]} {e.fee !== null && formatBRL(e.fee)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="border-t pt-2">
        <p className="font-medium">Fora da mensalidade</p>
        <p>
          Avulsos da competência · {formatBRL(r.manual)} | Parcelas com vencimento no mês ·{" "}
          {formatBRL(r.installments)}
        </p>
        <p className="text-xs text-muted-foreground">
          Valores registrados, incluindo os já pagos. Confira em Histórico e pagamentos.
        </p>
      </div>
      {s.difference !== 0 && (
        <p role="alert" className="rounded-lg border border-destructive p-3 text-destructive">
          O demonstrativo soma {formatBRL(r.report)}. Diferença de{" "}
          {formatBRL(Math.abs(s.difference))} em relação ao fechamento. Confira a contagem, os
          preços e as datas antes de prosseguir.
        </p>
      )}
    </section>
  );
}
