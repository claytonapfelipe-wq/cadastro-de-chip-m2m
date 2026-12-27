import { deadlineLabel, monthlyRecovery, recurringSuppliers } from "@/lib/dispute-report";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { disputeHistoryFn, saveDisputeFn } from "@/lib/api/disputes.functions";
import { listSuppliersFn } from "@/lib/api/suppliers.functions";
import { summarizeDisputes, type Change, type Snapshot } from "@/lib/disputes";
import { formatMoney, moneyToInput, parseMoney } from "@/lib/money";
import { todayBR, formatLocalDate } from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from "@/components/ui/dialog";

export type Draft = { review: number; reference: string; amount: number; note: string };
type Edit = Draft | { id: string; current: Snapshot };
export function Disputes() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Faturas e contestações
      </Button>
      {open && <DisputeDialog onClose={() => setOpen(false)} />}
    </>
  );
}
export function DisputeDialog({
  draft,
  focus,
  onClose,
}: {
  draft?: Draft;
  focus?: { id: string; current: Snapshot };
  onClose: () => void;
}) {
  const [edit, setEdit] = useState<Edit | undefined>(draft ?? focus);
  const [month, setMonth] = useState("");
  const [vendor, setVendor] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const qc = useQueryClient();
  const load = useServerFn(disputeHistoryFn);
  const list = useServerFn(listSuppliersFn);
  const save = useServerFn(saveDisputeFn);
  const history = useQuery({
    queryKey: ["invoice-history"],
    queryFn: () => load(),
    refetchOnMount: "always",
  });
  const suppliers = useQuery({ queryKey: ["fornecedores"], queryFn: () => list() });
  const names = new Map(suppliers.data?.suppliers.map((s) => [s.id, s.company_name]));
  const mutation = useMutation({
    mutationFn: (data: Change) => save({ data }),
    retry: false,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["invoice-history"] });
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
      setEdit(undefined);
      setSaved(true);
    },
    onError: (e) => setError(e.message),
  });
  const matches = (r: { month: string; supplier: string }) =>
    (!month || month === r.month) && (!vendor || vendor === r.supplier);
  const reviews = history.data?.reviews.filter(matches) ?? [];
  const cases = history.data?.cases.filter((d) => matches(d.current)) ?? [];
  const monthly = monthlyRecovery(cases);
  const recurring = recurringSuppliers(
    (history.data?.reviews ?? []).filter((r) => !vendor || r.supplier === vendor),
  );
  const totals = summarizeDisputes(
    cases.map((d) => d.current),
    todayBR(),
  );
  const current = edit && "current" in edit ? edit.current : null;
  const source =
    edit &&
    history.data?.reviews.find(
      (r) => r.id === ("current" in edit ? edit.current.review : edit.review),
    );
  function start(item: Edit) {
    setSaved(false);
    setError("");
    setEdit(item);
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {edit
              ? current
                ? "Registrar tratativa"
                : "Registrar contestação"
              : "Faturas e contestações"}
          </DialogTitle>
          <DialogDescription>
            Controle interno. Registre apenas créditos ou reembolsos já recebidos. Nenhuma mensagem
            será enviada ao fornecedor.
          </DialogDescription>
        </DialogHeader>
        {history.isError && (
          <p role="alert">
            Histórico indisponível.{" "}
            <Button onClick={() => void history.refetch()}>Tentar novamente</Button>
          </p>
        )}
        {history.isPending && <p>Buscando histórico…</p>}
        {edit ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (mutation.isPending) return;
              setError("");
              const form = new FormData(e.currentTarget);
              const text = (key: string) => String(form.get(key) ?? "").trim();
              function money(key: string) {
                const v = text(key);
                if (!v) return 0;
                const cents = parseMoney(v);
                if (
                  !/^\d+([.,]\d{1,2})?$/.test(v) ||
                  typeof cents !== "number" ||
                  cents > 100000000
                )
                  throw new Error("Confira os valores em reais. Exemplo 29,90.");
                return cents;
              }
              try {
                const note = text("note"),
                  due = text("due");
                if (!note) throw new Error("Descreva a tratativa.");
                if ("current" in edit) {
                  const credit = money("credit"),
                    refund = money("refund");
                  if (
                    credit + refund >
                    edit.current.amount - edit.current.credit - edit.current.refund
                  )
                    throw new Error("Recebimento maior que o saldo em aberto.");
                  mutation.mutate({
                    kind: "update",
                    id: edit.id,
                    revision: edit.current.revision,
                    credit,
                    refund,
                    note,
                    due,
                    ...(text("owner") ? { ownerId: text("owner") } : {}),
                    close: form.has("close"),
                  });
                } else {
                  const amount = money("amount"),
                    reference = text("reference");
                  if (!amount || !reference)
                    throw new Error("Informe referência e valor positivo.");
                  mutation.mutate({
                    kind: "open",
                    review: edit.review,
                    amount,
                    reference,
                    note,
                    due,
                    ...(text("owner") ? { ownerId: text("owner") } : {}),
                  });
                }
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <fieldset disabled={mutation.isPending} className="grid gap-3 text-sm">
              {source && (
                <strong>
                  {names.get(source.supplier) ?? source.supplier} · {source.month} · Conferência #
                  {source.id}
                </strong>
              )}
              {"current" in edit ? (
                <>
                  <p>
                    {edit.current.reference} · Saldo{" "}
                    {formatMoney(edit.current.amount - edit.current.credit - edit.current.refund)}
                  </p>
                  <label>
                    Novo crédito recebido (R$)
                    <Input name="credit" inputMode="decimal" />
                  </label>
                  <label>
                    Novo reembolso recebido (R$)
                    <Input name="refund" inputMode="decimal" />
                  </label>
                  <label>
                    <input type="checkbox" name="close" /> Encerrar mesmo sem recuperar todo o
                    valor. O encerramento é definitivo.
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Referência única da cobrança no mês
                    <Input
                      name="reference"
                      required
                      maxLength={120}
                      defaultValue={edit.reference}
                      placeholder="Fatura, linha ou protocolo"
                    />
                  </label>
                  <label>
                    Valor contestado (R$)
                    <Input
                      name="amount"
                      inputMode="decimal"
                      required
                      defaultValue={edit.amount ? moneyToInput(edit.amount) : ""}
                    />
                  </label>
                </>
              )}
              <label>
                Responsável pelo acompanhamento
                <select
                  name="owner"
                  className="block h-10 w-full rounded-md border bg-background px-2"
                  defaultValue={current?.owner?.id ?? ""}
                  required={!!current?.owner}
                >
                  <option value="">
                    {current?.owner ? "Escolha um administrador ativo" : "Eu assumo"}
                  </option>
                  {history.data?.owners?.map((o) => (
                    <option value={o.id} key={o.id}>
                      {o.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Prazo de resposta
                <Input name="due" type="date" required defaultValue={current?.due} />
              </label>
              <label>
                Tratativa ou protocolo
                <Input
                  name="note"
                  maxLength={500}
                  required
                  defaultValue={"note" in edit ? edit.note : ""}
                />
              </label>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => (draft || focus ? onClose() : setEdit(undefined))}
                >
                  Voltar
                </Button>
                <Button type="submit" disabled={!source}>
                  Salvar registro
                </Button>
              </div>
            </fieldset>
          </form>
        ) : (
          history.data && (
            <>
              {saved && <p role="status">Registro salvo.</p>}
              <div className="grid gap-2 sm:grid-cols-2">
                <label>
                  Competência
                  <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
                </label>
                <label>
                  Fornecedor
                  <select
                    className="block h-10 w-full rounded-md border bg-background px-2"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                  >
                    <option value="">Todos</option>
                    {suppliers.data?.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.company_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="rounded-lg bg-muted p-3 text-sm">
                <strong>
                  Em aberto {formatMoney(totals.pending)} · Recuperado{" "}
                  {formatMoney(totals.credit + totals.refund)}
                </strong>
                <p>
                  Créditos {formatMoney(totals.credit)} · Reembolsos {formatMoney(totals.refund)} ·
                  Encerrado sem recuperação {formatMoney(totals.unrecovered)}
                </p>
                <p>Prazos vencidos em aberto · {totals.overdue}</p>
              </div>
              <details>
                <summary className="cursor-pointer font-semibold">
                  Economia realizada por mês de registro
                </summary>
                <p className="my-2 text-xs text-muted-foreground">
                  Créditos e reembolsos lançados em cada mês, no horário de Brasília, para as
                  faturas filtradas. A competência acima é a da fatura.
                </p>
                {!monthly.length ? (
                  <p>Nenhum recebimento registrado.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm tabular-nums">
                      <thead>
                        <tr>
                          <th>Mês</th>
                          <th>Créditos</th>
                          <th>Reembolsos</th>
                          <th>Recuperado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthly.map((r) => (
                          <tr key={r.month} className="border-t">
                            <td>{r.month}</td>
                            <td>{formatMoney(r.credit)}</td>
                            <td>{formatMoney(r.refund)}</td>
                            <td>{formatMoney(r.credit + r.refund)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </details>
              <details>
                <summary className="cursor-pointer font-semibold">
                  Fornecedores com divergências recorrentes ({recurring.length})
                </summary>
                <p className="text-xs text-muted-foreground">
                  Divergências para revisão em duas ou mais competências de todo o histórico. Cada
                  competência conta uma vez.
                </p>
                {recurring.map((r) => (
                  <Button
                    key={r.id}
                    variant="link"
                    onClick={() => {
                      setVendor(r.id);
                      setMonth("");
                    }}
                  >
                    {names.get(r.id) ?? r.id} · {r.count} meses
                  </Button>
                ))}
              </details>
              <details open={!cases.length}>
                <summary className="cursor-pointer font-semibold">
                  Conferências mensais ({reviews.length})
                </summary>
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm"
                  >
                    <div>
                      {r.month} · {names.get(r.supplier) ?? r.supplier} · #{r.id} ·{" "}
                      {formatDateTimeBR(r.at)}
                      <p>
                        {r.count} registros · {r.flagged} para revisar ·{" "}
                        {r.total == null ? "Total indisponível" : formatMoney(r.total)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => start({ review: r.id, reference: "", amount: 0, note: "" })}
                    >
                      Registrar contestação
                    </Button>
                  </div>
                ))}
              </details>
              {cases.map(({ current: d, id, history: events }) => (
                <article key={id} className="space-y-1 rounded-lg border p-3 text-sm">
                  <strong>
                    {names.get(d.supplier) ?? d.supplier} · {d.month} · {d.reference}
                  </strong>
                  <p>
                    Contestado {formatMoney(d.amount)} · Recebido {formatMoney(d.credit + d.refund)}{" "}
                    ·{" "}
                    {d.closed
                      ? "Encerrada"
                      : "Pendente " + formatMoney(d.amount - d.credit - d.refund)}
                  </p>
                  <p className={!d.closed && d.due < todayBR() ? "text-destructive" : ""}>
                    Responsável · {d.owner?.name ?? "Sem atribuição"} ·{" "}
                    {d.closed ? "Prazo" : deadlineLabel(d.due, todayBR())} ·{" "}
                    {formatLocalDate(d.due)} · Última tratativa por {d.actor}
                  </p>
                  <details>
                    <summary className="cursor-pointer">
                      Histórico da contestação · Conferência #{d.review}
                    </summary>
                    {events.map(({ at, event: e }) => (
                      <p key={e.revision} className="border-t py-2">
                        {formatDateTimeBR(at)} · {e.actor} · Responsável{" "}
                        {e.owner?.name ?? "sem atribuição"} · {e.note} · Prazo{" "}
                        {formatLocalDate(e.due)} · Créditos acumulados {formatMoney(e.credit)} ·
                        Reembolsos acumulados {formatMoney(e.refund)}
                        {e.closed ? " · Encerrada" : ""}
                      </p>
                    ))}
                  </details>
                  {!d.closed && (
                    <Button size="sm" onClick={() => start({ id, current: d })}>
                      Registrar tratativa
                    </Button>
                  )}
                </article>
              ))}
              {!cases.length && <p>Nenhuma contestação para os filtros atuais.</p>}
            </>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
