import { useState } from "react";
import { plural } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import type { analyzeMargins } from "@/lib/margins";
import { Button } from "@/components/ui/button";
import { FinancialLines } from "./FinancialLines";
import type { FinancialFilter } from "@/lib/financial-lines";

type Analysis = ReturnType<typeof analyzeMargins>;
export function Margins({
  summary,
  customers,
  openGroup,
  openCustomer,
}: {
  summary: Analysis["summary"];
  customers: (Analysis["customers"][number] & { nome: string })[];
  openGroup: (key: FinancialFilter["group"]) => void;
  openCustomer: (id: string) => void;
}) {
  const [line, setLine] = useState<string | null>(null);
  const [view, setView] = useState<"lines" | "clients">("lines");
  const [limit, setLimit] = useState(10);
  const names = new Map(customers.map((c) => [c.id, c.nome]));
  const negative = customers
    .filter((c) => c.balance !== null && c.balance < 0)
    .sort((a, b) => a.balance! - b.balance!);
  const pending = customers.filter((c) => c.balance === null).length;
  const count = view === "lines" ? summary.losses.length : negative.length;
  return (
    <section className="space-y-3" aria-label="Custos e margens">
      <h2 className="text-lg font-semibold">Custos e margens</h2>
      <p className="text-sm text-muted-foreground">
        Estimativa mensal para linhas ativas. Considera o valor de compra como custo recorrente.
        Confira se a operadora cobra esse valor todo mês. Revendedores têm faturamento próprio e
        ficam fora desta análise.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="cartao-numero p-4">
          <p className="text-sm font-semibold">Custo sem titular</p>
          <p className="my-2 text-2xl font-bold tabular-nums">
            {formatMoney(summary.idleCost)}/mês
          </p>
          <p className="text-xs text-muted-foreground">
            {plural(summary.idleCount, "linha")} com custo positivo ·{" "}
            {formatMoney(summary.idleCost * 12)} em 12 meses se o custo continuar igual.
          </p>
          <Button size="sm" variant="link" className="px-0" onClick={() => openGroup("ociosas")}>
            Ver linhas para reutilizar
          </Button>
        </div>
        <div className="cartao-numero p-4">
          <p className="text-sm font-semibold">Venda abaixo do custo</p>
          <p className="my-2 text-2xl font-bold tabular-nums">
            {formatMoney(summary.shortfall)}/mês
          </p>
          <p className="text-xs text-muted-foreground">
            Diferença para cobrir o custo de {plural(summary.losses.length, "linha")} de clientes.
            Revise preços e contratos.
          </p>
        </div>
        <div className="cartao-numero p-4">
          <p className="text-sm font-semibold">Clientes com margem negativa</p>
          <p className="my-2 text-2xl font-bold tabular-nums">{negative.length}</p>
          <p className="text-xs text-muted-foreground">
            Saldo das linhas ativas de cada cliente. As perdas por linha já entram nesse cálculo.
          </p>
        </div>
      </div>
      {(summary.incomplete > 0 || summary.idleUnknown > 0) && (
        <div className="rounded-lg border p-3 text-sm">
          {summary.incomplete > 0 && (
            <p>
              {plural(summary.incomplete, "linha")} com dados incompletos ·{" "}
              {plural(pending, "cliente")} sem margem calculada.
            </p>
          )}
          {summary.idleUnknown > 0 && (
            <p>
              {plural(summary.idleUnknown, "linha")} sem titular e sem custo informado fora da
              estimativa.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            {(summary.idleUnknown > 0 || customers.some((c) => c.missingCost)) && (
              <Button size="sm" variant="link" className="px-0" onClick={() => openGroup("custo")}>
                Revisar custos
              </Button>
            )}
            {customers.some((c) => c.sem_preco) && (
              <Button
                size="sm"
                variant="link"
                className="px-0"
                onClick={() => openGroup("mensalidades")}
              >
                Revisar mensalidades
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap gap-2">
          {(["lines", "clients"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              aria-pressed={view === k}
              variant={view === k ? "default" : "outline"}
              onClick={() => {
                setView(k);
                setLimit(10);
              }}
            >
              {k === "lines" ? "Linhas com perda" : "Clientes com perda"}
            </Button>
          ))}
        </div>
        {count === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhum saldo negativo entre os registros completos.
          </p>
        )}
        {view === "lines"
          ? summary.losses.slice(0, limit).map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-sm"
              >
                <div>
                  <button
                    type="button"
                    className="font-medium text-primary underline"
                    onClick={() => openCustomer(l.client)}
                  >
                    {names.get(l.client)}
                  </button>{" "}
                  · {l.label}
                  <p className="text-xs text-muted-foreground">
                    Venda {formatMoney(l.sale)} · Custo {formatMoney(l.cost)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <strong className="text-destructive">{formatMoney(l.balance)}</strong>
                  <Button size="sm" variant="outline" onClick={() => setLine(l.id)}>
                    Revisar linha
                  </Button>
                </div>
              </div>
            ))
          : negative.slice(0, limit).map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-sm"
              >
                <div>
                  <button
                    type="button"
                    className="font-medium text-primary underline"
                    onClick={() => openCustomer(c.id)}
                  >
                    {c.nome}
                  </button>{" "}
                  · {plural(c.linhas, "linha")}
                  <p className="text-xs text-muted-foreground">
                    Venda {formatMoney(c.previsto_cents)} · Custo {formatMoney(c.cost)}
                  </p>
                </div>
                <strong className="text-destructive">{formatMoney(c.balance)}</strong>
              </div>
            ))}
        {count > limit && (
          <Button variant="ghost" onClick={() => setLimit(limit + 10)}>
            Mostrar mais
          </Button>
        )}
      </div>
      {line && <FinancialLines group="clientes" lineId={line} onClose={() => setLine(null)} />}
    </section>
  );
}
