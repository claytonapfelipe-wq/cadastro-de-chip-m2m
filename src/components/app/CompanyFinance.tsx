import { plural } from "@/lib/utils";
import { toast } from "sonner";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { addMonths, format, parseISO } from "date-fns";
import { companyFinanceFn } from "@/lib/api/dashboard-indicadores.functions";
import { currentCompetence } from "@/lib/reseller-contracts";
import { consolidate } from "@/lib/company-finance";
import { formatBRL } from "@/lib/reseller-calculator";
import { Button } from "@/components/ui/button";

export function CompanyFinance({
  open,
}: {
  open: (group: "avaliarCancelamento" | "livres" | "custoAtivo" | "mensalidades") => void;
}) {
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const start = parseISO(currentCompetence() + "-01");
  const months = Array.from({ length: 12 }, (_, i) => addMonths(start, i));
  const month = format(months[offset]!, "yyyy-MM");
  const load = useServerFn(companyFinanceFn);
  const q = useQuery({
    queryKey: ["dashboard-indicadores", "finance", month],
    queryFn: () => load({ data: month }),
    refetchInterval: 60000,
  });
  const d = q.data;
  const t = d && consolidate(d);
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4" id="financeiro-geral">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Financeiro consolidado</h2>
        <select
          aria-label="Mês da previsão"
          className="rounded-md border bg-background p-2 text-sm"
          value={offset}
          onChange={(e) => setOffset(Number(e.target.value))}
        >
          {months.map((m, i) => (
            <option key={i} value={i}>
              {m.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}
            </option>
          ))}
        </select>
      </div>
      {q.isError ? (
        <p role="alert">
          Falha na consulta.{" "}
          <Button variant="outline" onClick={() => q.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : !d || !t ? (
        <p>Conferindo os valores…</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Projeção com a carteira atual · {d.customers} clientes com plano · {d.active} linhas
            ativas · {d.trackers} IMEIs distintos · {d.tags} AirTags ativas
          </p>
          <div className="flex gap-2">
            {(["pdf", "xlsx"] as const).map((ext) => (
              <Button
                key={ext}
                disabled={busy}
                size="sm"
                variant="outline"
                onClick={async () => {
                  setBusy(true);
                  try {
                    const file = await (
                      await import("@/lib/finance-report")
                    ).financeFile(d, month, ext);
                    const a = document.createElement("a");
                    const url = URL.createObjectURL(file);
                    a.href = url;
                    a.download = "CarBlock-Financeiro-" + month + "." + ext;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 60000);
                  } catch {
                    toast.error("Falha ao gerar relatório. Tente novamente.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Baixar {ext === "pdf" ? "PDF" : "Excel"}
              </Button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Receita prevista", formatBRL(t.revenue)],
              ["Custos conhecidos", formatBRL(t.expenses)],
              [t.incomplete ? "Saldo parcial" : "Saldo previsto", formatBRL(t.balance)],
              [
                t.incomplete ? "Margem parcial" : "Margem prevista",
                t.margin === null
                  ? "—"
                  : t.margin.toLocaleString("pt-BR", {
                      style: "percent",
                      maximumFractionDigits: 1,
                    }),
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-muted/60 p-3">
                <div className="text-xs font-semibold">{label}</div>
                <strong className="text-xl tabular-nums">{value}</strong>
              </div>
            ))}
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Custo do estoque identificado", formatBRL(d.stockCost ?? 0)],
              ["Equivalente mensal • clientes", formatBRL(d.monthly ?? 0)],
              ["Descontos do mês já deduzidos", formatBRL(d.discounts ?? 0)],
              ["Custo em cancelamento", formatBRL(d.pendingCost ?? 0)],
              ["Linhas ativas sem receita • exceto revendas", d.unpaidLines],
              ["Cadastros habilitados sem serviço", d.noEquipment],
              ["Clientes desativados com linha ativa", d.inactiveOwners],
            ].map(([label, value]) => (
              <div className="rounded-lg border p-3" key={label}>
                {label}
                <strong className="block text-lg">{value}</strong>
              </div>
            ))}
          </div>
          {!!d.inactiveOwners && (
            <a className="block text-destructive underline" href="/clientes?status=inativos">
              Revisar clientes desativados com linhas ativas
            </a>
          )}
          {!!d.pendingMissing && (
            <p>{d.pendingMissing} linhas em cancelamento sem custo informado.</p>
          )}
          {t.incomplete && (
            <div
              role="status"
              className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
            >
              <strong>Dados incompletos · confira antes de usar a margem</strong>
              {d.free > 0 && (
                <p>
                  {d.free} linhas ativas sem titular, {d.freeWithTracker} com IMEI. Custo incluído
                  de {formatBRL(d.freeCost)}.{" "}
                  <button className="underline" onClick={() => open("livres")}>
                    Ver linhas
                  </button>
                </p>
              )}
              {d.missingCost > 0 && (
                <p>
                  <button className="underline" onClick={() => open("custoAtivo")}>
                    Revisar linhas sem custo ({d.missingCost} ativas)
                  </button>
                </p>
              )}
              {d.missingPrice > 0 && (
                <p>
                  <button className="underline" onClick={() => open("mensalidades")}>
                    Revisar mensalidades ({d.missingPrice})
                  </button>
                </p>
              )}
              {d.missingFees > 0 && <p>{d.missingFees} eventos sem taxa registrada.</p>}
            </div>
          )}
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <h3 className="font-semibold">
              Economia potencial · {plural(d.candidates, "candidata", "candidatas")} a cancelamento
            </h3>
            <strong>
              {formatBRL(d.savings)}/mês · {formatBRL(d.savings * 12)} em 12 meses
            </strong>
            <p>
              Estimativa bruta se todas as candidatas forem canceladas, a preços constantes e sem
              taxas de saída. Os custos continuam no saldo até o cancelamento efetivo.
            </p>
            {d.unknownSavings > 0 && (
              <p>Fora da estimativa por custo ausente ou zerado · {d.unknownSavings}</p>
            )}
            {d.candidates > 0 && (
              <Button variant="outline" size="sm" onClick={() => open("avaliarCancelamento")}>
                Conferir candidatas
              </Button>
            )}
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="font-semibold">Receitas do mês</h3>
              <Line name={`Planos de rastreamento · ${d.chips} linhas`} value={d.chipRevenue} />
              <Line name="AirTags" value={d.tagRevenue} />
              <Line name="Revendedores · a emitir" value={d.forecast} />
              <Line name="Faturas emitidas" value={d.issued} />
              <Line name="Avulsos" value={d.manual} />
              <Line name="Parcelas com vencimento no mês" value={d.installments} />
            </div>
            <div>
              <h3 className="font-semibold">Custos do mês</h3>
              <Line name="Linhas ativas, inclusive sem titular" value={d.cost} />
              <Line name="Linhas em cancelamento" value={d.pendingCost ?? 0} />
              <Line name="Cancelamentos efetivados" value={d.cancel} />
              <Line name="Reativações efetivadas" value={d.resume} />
              <p className="my-2 text-xs text-muted-foreground">
                Pendentes hoje, fora das taxas · {d.pendingCancel} cancelamentos e {d.pendingResume}{" "}
                reativações
              </p>
              <h3 className="mt-4 font-semibold">Cobranças de revendedores</h3>
              <Line name="Recebido" value={d.received} />
              <Line name="A receber" value={t.registered - d.received} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            O rastreador entra no valor do plano. Os recebimentos já fazem parte das cobranças
            registradas. O saldo considera custos de linhas e taxas registradas, sem despesas
            administrativas, impostos ou aquisição de equipamentos.
          </p>
        </>
      )}
    </section>
  );
}
function Line({ name, value }: { name: string; value: number }) {
  return (
    <div className="flex justify-between gap-3 border-b py-2 text-sm">
      <span>{name}</span>
      <strong className="whitespace-nowrap tabular-nums">{formatBRL(value)}</strong>
    </div>
  );
}
