import { Equipment, PlanTotal } from "./CustomerSummary";
import { vehiclePrice } from "@/lib/customer-summary";
import { plural } from "@/lib/utils";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { portfolioFn, pricesFn } from "@/lib/api/customers.functions";
import { prices, quote } from "@/lib/customer-prices";
import { nextDue, periods, type Period } from "@/lib/service-plan";
import { todayBR } from "@/lib/chip-rules";
import { formatMoney as money, moneyToInput, parseMoney } from "@/lib/money";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
type Item = Awaited<ReturnType<typeof portfolioFn>>["items"][number];
const br = (date: string) => date.split("-").reverse().join("/");
export function CustomerPortfolio({ id, name, expanded=false }: { id: string; name: string;expanded?:boolean }) {
  const get = useServerFn(portfolioFn);
  const q = useQuery({
    queryKey: ["customer-details", id, "portfolio"],
    queryFn: () => get({ data: id }),
  });
  const [edit, setEdit] = useState<Item[]>();
  const data = q.data;
  if (!data) return <p>{q.error ? "Resumo financeiro indisponível." : "Consultando planos…"}</p>;
  const items = data.items;
  const chips = items.filter((i) => i.kind === "chip").length;
  const monthly = Math.round(items.reduce((s, i) => s + i.net / i.months, 0));
  const dates = items.map((i) => (i.due ? nextDue(i.due, i.months, todayBR()) : ""));
  const next = dates.filter(Boolean).sort()[0];
  const amount = items.reduce((s, i, j) => s + (dates[j] === next ? i.net : 0), 0);
  return (
    <section
      className="space-y-3 rounded-xl border bg-muted/30 p-4 text-sm"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <h3 className="font-semibold">Resumo financeiro do cliente</h3>
      {data.summary ? (
        <Equipment data={data.summary} />
      ) : (
        <p>
          {plural(chips, "linha ativa", "linhas ativas")} ·{" "}
          {plural(data.trackers, "rastreador", "rastreadores")} ·{" "}
          {plural(items.length - chips, "AirTag")} ·{" "}
          {plural(data.cancelled, "linha cancelada vinculada", "linhas canceladas vinculadas")}
        </p>
      )}
      {data.cancelled > 0 && (
        <a href="/reativacao" className="text-primary underline">
          Consultar linhas para reativação
        </a>
      )}
      {!data.active ? (
        <p role="alert" className="font-medium text-amber-700">
          {chips
            ? "Atenção! Cliente desativado com linha ativa. Confira a transferência, estoque ou cancelamento."
            : "Cadastro desativado."}{" "}
          Sem receita prevista.
        </p>
      ) : !items.length ? (
        data.summary?.ownLines ? (
          <PlanTotal data={data.summary} />
        ) : (
          <p>Sem serviço ativo vinculado. Confira os equipamentos abaixo.</p>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              Equivalente mensal · linhas, plataforma e AirTags
              {data.summary ? (
                <PlanTotal data={data.summary} />
              ) : (
                <strong className="block text-lg">{money(monthly)}</strong>
              )}
            </div>
            <div>
              Próximo vencimento {next && br(next)}
              <strong className="block text-lg">
                {next && !items.some((i, j) => dates[j] === next && !i.net)
                  ? money(amount)
                  : "A definir"}
              </strong>
            </div>
          </div>
          {items.some((i) => !i.due || !i.net) && (
            <p className="text-amber-700">Há planos sem preço ou vencimento confirmado.</p>
          )}
          {chips > 0 && (
            <div className="rounded-lg bg-background p-3">
              <strong>Tabela para {plural(chips, "veículo", "veículos")}</strong>
              <p className="text-xs">Uma linha ativa por veículo. AirTags à parte.</p>
              {Object.entries(periods).map(([key, label]) => {
                const unit = vehiclePrice[Number(key) as Period];
                return (
                  <div key={key} className="flex flex-wrap justify-between gap-x-2 text-sm">
                    <span>
                      {label} · {chips} × {money(unit)}
                    </span>
                    <strong>{money(unit * chips)}</strong>
                  </div>
                );
              })}
              {!edit && (
                <Button type="button" size="sm" className="mt-2" onClick={() => setEdit(items)}>
                  Aplicar tabela aos veículos
                </Button>
              )}
            </div>
          )}
          {!edit ? (
            <details open={expanded}>
              <summary className="cursor-pointer font-medium text-primary">
                Ver valores e ajustar planos
              </summary>
              <div className="mt-2 max-h-56 overflow-auto">
                {items.map((i, j) => (
                  <p key={i.id} className="border-b py-2">
                    {i.label} · {periods[i.months as Period]} · {money(i.net)}{" "}
                    {i.gross && i.gross > i.net && " · desconto " + money(i.gross - i.net)} ·{" "}
                    {dates[j] ? br(dates[j]) : "Sem vencimento"}
                  </p>
                ))}
              </div>
              <Button type="button" size="sm" className="mt-2" onClick={() => setEdit(items)}>
                Ajustar plano e desconto
              </Button>
            </details>
          ) : (
            <Editor {...{ id, name, items: edit }} close={() => setEdit(undefined)} />
          )}
        </>
      )}
    </section>
  );
}
function Editor({
  id,
  name,
  items,
  close,
}: {
  id: string;
  name: string;
  items: Item[];
  close: () => void;
}) {
  const vehicles = items.filter((i) => i.kind === "chip");
  const [standard, setStandard] = useState(vehicles.length > 0);
  const [values, set] = useState<Record<string, string>>({});
  const [months, period] = useState<Period>(1);
  const [due, date] = useState("");
  const [type, mode] = useState("none");
  const [discount, change] = useState("");
  const [review, confirm] = useState(false);
  const save = useServerFn(pricesFn),
    qc = useQueryClient();
  const m = useMutation({
    mutationFn: (payload: Parameters<typeof prices.parse>[0]) =>
      save({ data: prices.parse(payload) }),
    onSuccess: () => {
      atualizarIndicadoresDeChips(qc);
      void qc.invalidateQueries({ queryKey: ["airtags"] });
      toast.success("Plano atualizado.");
      close();
    },
  });
  const selected = standard ? vehicles : items.filter((i) => values[i.id] !== undefined);
  const rows = selected.map((i) => ({
    kind: i.kind,
    id: i.id,
    revision: i.revision,
    gross: standard
      ? vehiclePrice[months]
      : Math.round(Number(values[i.id]?.replace(",", ".")) * 100 * months),
  }));
  const off = type === "none" ? 0 : parseMoney(discount);
  const percent = type === "pct";
  const calc = quote(
    rows.map((i) => i.gross),
    Number(off),
    percent,
  );
  const input = prices.safeParse({ id, items: rows, months, due, discount: off, percent });
  const underMinimum =
    months === 1 &&
    rows.some((i) => i.kind === "chip" && i.gross * (calc.total / calc.gross) < 3500);
  const valid =
    !underMinimum &&
    input.success &&
    due >= todayBR() &&
    calc.total > 0 &&
    (!percent || Number(off) < 10000) &&
    selected.every(
      (i) =>
        (!i.started || i.started <= due) &&
        (standard || /^\d+([.,]\d{1,2})?$/.test(values[i.id] ?? "")),
    ) &&
    (type === "none" || (/^\d+([.,]\d{1,2})?$/.test(discount) && Number(off) > 0));
  const toggle = (i: Item) =>
    set((prev) => {
      const v = { ...prev };
      if (v[i.id] !== undefined) delete v[i.id];
      else v[i.id] = moneyToInput(Math.round((i.gross ?? i.net) / i.months));
      return v;
    });
  return (
    <div className="space-y-3">
      <strong>
        {review
          ? "Confira o plano de " + name
          : standard
            ? "Tabela por veículo"
            : "Selecione os serviços e informe o preço mensal bruto"}
      </strong>
      <p>
        O novo plano substitui valores, descontos e vencimentos somente dos itens selecionados.
        Confira os centavos ao converter planos antigos.
      </p>
      {!review && vehicles.length > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setStandard(!standard);
            mode("none");
            change("");
          }}
        >
          {standard
            ? "Escolher itens e valores personalizados"
            : "Usar tabela para todos os veículos"}
        </Button>
      )}
      {standard ? (
        <p className="rounded-lg bg-background p-3">
          {vehicles.length} × {money(vehiclePrice[months])} · {periods[months]}
          <strong className="block text-lg">Total do ciclo {money(calc.total)}</strong>Desconto do
          ciclo incluído. AirTags mantidas à parte.
        </p>
      ) : (
        <div className="max-h-52 overflow-auto">
          {(review ? selected : items).map((i) => (
            <div className="flex items-center gap-2 py-1" key={i.id}>
              <label className="flex-1">
                <input
                  type="checkbox"
                  disabled={review}
                  checked={values[i.id] !== undefined}
                  onChange={() => toggle(i)}
                />{" "}
                {i.label}
              </label>
              {values[i.id] !== undefined && (
                <Input
                  className="w-28"
                  disabled={review}
                  aria-label={"Mensalidade de " + i.label}
                  inputMode="decimal"
                  value={values[i.id]}
                  onChange={(e) => set({ ...values, [i.id]: e.target.value })}
                />
              )}
            </div>
          ))}
        </div>
      )}
      <fieldset disabled={review} className="grid grid-cols-2 gap-3">
        <label>
          Periodicidade
          <select
            className="block w-full rounded border bg-background p-2"
            value={months}
            onChange={(e) => period(Number(e.target.value) as Period)}
          >
            {Object.entries(periods).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Próximo vencimento
          <Input type="date" min={todayBR()} value={due} onChange={(e) => date(e.target.value)} />
        </label>
        {!standard && (
          <label>
            Desconto por ciclo
            <select
              className="block w-full rounded border bg-background p-2"
              value={type}
              onChange={(e) => {
                mode(e.target.value);
                change("");
              }}
            >
              <option value="none">Sem desconto</option>
              <option value="pct">Percentual (%)</option>
              <option value="fixed">Valor fixo (R$)</option>
            </select>
          </label>
        )}
        {type !== "none" && (
          <label>
            {percent ? "Percentual" : "Valor (R$)"}
            <Input inputMode="decimal" value={discount} onChange={(e) => change(e.target.value)} />
          </label>
        )}
      </fieldset>
      {underMinimum && (
        <p role="alert">
          O preço mensal após desconto deve ser de pelo menos R$ 35,00 por veículo.
        </p>
      )}
      {valid ? (
        <p className="rounded-lg bg-background p-3">
          {rows.length} serviços · {periods[months]} · {br(due)}
          <br />
          Bruto {money(calc.gross)} − desconto {money(calc.off)}
          <strong className="block text-lg">Total a receber {money(calc.total)}</strong>Equivalente
          mensal {money(Math.round(calc.total / months))}
        </p>
      ) : (
        <p>
          Selecione serviços, valores positivos e vencimento a partir de hoje e da ativação. O
          desconto deve ser menor que o total.
        </p>
      )}
      {m.error && <p role="alert">{m.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={m.isPending}
          onClick={() => (review ? confirm(false) : close())}
        >
          {review ? "Voltar e corrigir" : "Cancelar ajuste"}
        </Button>
        <Button
          type="button"
          disabled={!valid || m.isPending}
          onClick={() => {
            if (valid && input.success) {
              if (review) m.mutate(input.data);
              else confirm(true);
            }
          }}
        >
          {review ? "Confirmar e salvar" : "Conferir valores"}
        </Button>
      </div>
    </div>
  );
}
