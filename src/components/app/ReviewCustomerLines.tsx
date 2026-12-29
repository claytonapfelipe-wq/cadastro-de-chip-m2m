import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { linkedLinesFn, changeHolderFn } from "@/lib/api/customers.functions";
import { cancelCustomerLineFn } from "@/lib/api/customers.functions";
import { AssignmentDialog, type CustomerIdentity } from "./CustomerLines";
import { Button } from "@/components/ui/button";
import { CHIP_LABELS, type ChipStatus } from "@/lib/chip-rules";
import { formatMoney } from "@/lib/money";

type Line = Awaited<ReturnType<typeof linkedLinesFn>>["rows"][number];
export function ReviewCustomerLines({
  customer,
  confirm,
  disabled,
  refresh,
}: {
  customer: CustomerIdentity;
  confirm: (lines: Record<string, number>) => void;
  disabled: boolean;
  refresh: () => void;
}) {
  const load = useServerFn(linkedLinesFn),
    unlink = useServerFn(changeHolderFn);
  const [kept, keep] = useState<Record<string, number>>({});
  const [choice, choose] = useState<{ line: Line; action: "transfer" | "stock" | "cancel" }>();
  const q = useQuery({
    queryKey: ["customer-details", customer.id, "review-destinations"],
    queryFn: async () => {
      const rows: Line[] = [];
      for (let page = 0; ; page++) {
        const r = await load({ data: { id: customer.id, page } });
        rows.push(...r.rows);
        if (rows.length >= r.total) return rows;
        if (!r.rows.length) throw Error("Atualize as linhas para continuar.");
      }
    },
  });
  function done() {
    choose(undefined);
    refresh();
    void q.refetch();
  }
  const request = useServerFn(cancelCustomerLineFn);
  const [reason, setReason] = useState("");
  const cancel = useMutation({
    mutationFn: (l: Line) =>
      request({ data: { chip: l.id, revision: l.revision, customer: customer.id, reason } }),
    onSuccess: done,
  });
  const stock = useMutation({
    mutationFn: (l: Line) =>
      unlink({
        data: {
          chip: l.id,
          revision: l.revision,
          expected: customer.id,
          customer: null,
          reason: "outro",
        },
      }),
    onSuccess: done,
  });
  if (q.error) return <p role="alert">{q.error.message}</p>;
  if (!q.data) return <p>Consultando linhas…</p>;
  const rows = q.data;
  const reviewed = Object.fromEntries(rows.map((l) => [l.id, l.revision]));
  return (
    <>
      {!!rows.length && (
        <p className="text-sm">
          Escolha o destino de cada linha. Transferências, devoluções ao estoque e envios para
          cancelamento são salvos ao confirmar cada operação, mesmo se desistir de inativar o
          cliente.
        </p>
      )}
      {rows.map((l) => (
        <div key={l.id} className="space-y-2 rounded-lg border p-3 text-sm">
          <strong>
            {l.msisdn || l.iccid} · {l.vehicle_plate || "Sem placa"} ·{" "}
            {CHIP_LABELS[l.status as ChipStatus]}
          </strong>
          <p>
            IMEI {l.imei || "—"} ·{" "}
            {l.tracker_mode === "locacao"
              ? "Locação — solicite a devolução do rastreador da Carblock."
              : l.tracker_mode === "compra"
                ? "Compra — rastreador do cliente."
                : "Confira a propriedade do rastreador."}
          </p>
          {l.status === "ativo" && (
            <p className="text-amber-800 dark:text-amber-300">
              A linha ativa continua gerando despesas{" "}
              {l.cost_cents != null ? formatMoney(l.cost_cents) + "/mês" : ""}, inclusive em
              estoque.
            </p>
          )}
          <fieldset
            disabled={disabled || stock.isPending || cancel.isPending}
            className="flex flex-wrap gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => choose({ line: l, action: "transfer" })}
            >
              Transferir
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                stock.reset();
                choose({ line: l, action: "stock" });
              }}
            >
              Retornar ao estoque
            </Button>
            {["ativo", "aguardando_ativacao", "inativo"].includes(l.status) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  cancel.reset();
                  setReason("");
                  choose({ line: l, action: "cancel" });
                }}
              >
                Enviar para cancelamento
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              aria-pressed={kept[l.id] === l.revision}
              variant={kept[l.id] === l.revision ? "default" : "outline"}
              onClick={() => keep({ ...kept, [l.id]: kept[l.id] === l.revision ? -1 : l.revision })}
            >
              {kept[l.id] === l.revision ? "✓ " : ""}
              {l.status === "ativo" ? "Manter ativa e vinculada" : "Manter vínculo neste estado"}
            </Button>
          </fieldset>
          {choice?.line.id === l.id && choice.action === "stock" && (
            <div>
              Desvincular a linha {l.msisdn || l.iccid} de {customer.name} e retornar ao estoque?
              <Button disabled={stock.isPending} onClick={() => choose(undefined)}>
                Não
              </Button>
              <Button disabled={stock.isPending} onClick={() => stock.mutate(choice.line)}>
                Sim, confirmar retorno
              </Button>
              {stock.error && <p role="alert">{stock.error.message}</p>}
            </div>
          )}
        </div>
      ))}
      {choice?.action === "transfer" && (
        <AssignmentDialog
          transfer
          chip={choice.line}
          target={customer}
          onClose={() => choose(undefined)}
          onSaved={done}
        />
      )}
      {choice?.action === "cancel" && (
        <div className="space-y-2 rounded-lg border p-3">
          <p>
            Desvincular {choice.line.msisdn || choice.line.iccid} e registrar na fila de
            cancelamento? Envie o pedido à operadora antes de confirmar. Nenhum e-mail será
            enviado.
          </p>
          <label>
            Motivo obrigatório
            <input
              className="block w-full rounded border bg-background p-2"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button disabled={cancel.isPending} onClick={() => choose(undefined)}>
            Voltar
          </Button>
          <Button
            variant="destructive"
            disabled={!reason.trim() || cancel.isPending}
            onClick={() => cancel.mutate(choice.line)}
          >
            Confirmar pedido
          </Button>
          {cancel.error && <p role="alert">{cancel.error.message}</p>}
        </div>
      )}
      <Button
        disabled={
          disabled ||
          stock.isPending ||
          q.isFetching ||
          rows.some((l) => kept[l.id] !== l.revision) ||
          !!choice
        }
        onClick={() => confirm(reviewed)}
      >
        Confirmar inativação
      </Button>
    </>
  );
}
