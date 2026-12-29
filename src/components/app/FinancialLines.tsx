import { BatchReview } from "./BatchReview";
import { LineDestination } from "./LineDestination";
import { formatDateTimeBR } from "@/lib/datetime";
import { plural } from "@/lib/utils";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { financialLinesFn } from "@/lib/api/dashboard-indicadores.functions";
import { chipOptionsFn } from "@/lib/api/chips.functions";
import {
  financialSearch,
  financialTitles,
  pageSize,
  type FinancialFilter,
} from "@/lib/financial-lines";
import { CHIP_LABELS, type ChipRow } from "@/lib/chip-rules";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ChipFormDialog } from "./ChipDialogs";
import { ChipCustomerDetails, StockAssignment } from "./CustomerDialogs";

export function FinancialLines({
  group,
  lineId,
  onSaved,
  onClose,
}: {
  lineId?: string;
  onSaved?: () => void;
  group: FinancialFilter["group"];
  onClose: () => void;
}) {
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [assign, setAssign] = useState<ChipRow | null>(null);
  const [editing, setEditing] = useState<ChipRow | null>(null);
  const [customer, setCustomer] = useState<string | null>(null);
  const qc = useQueryClient();
  const load = useServerFn(financialLinesFn);
  const optionsFn = useServerFn(chipOptionsFn);
  const options = useQuery({ queryKey: ["chip-options"], queryFn: () => optionsFn() });
  const filter = { group, q, page, ...(lineId ? { lineId } : {}) };
  const lines = useQuery({
    queryKey: ["financial-lines", filter],
    queryFn: () => load({ data: filter }),
  });
  const refresh = () => {
    atualizarIndicadoresDeChips(qc);
    onSaved?.();
  };
  const total = lines.data?.total;
  useEffect(() => {
    if (total !== undefined && page > 0 && page * pageSize >= total)
      setPage(Math.max(0, Math.ceil(total / pageSize) - 1));
  }, [page, total]);
  const identify = group === "vinculadasSemImei" || group === "livresSemImei";
  const sale = !!lineId || group === "venda" || group === "mensalidades" || group === "clientes";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{financialTitles[group]}</DialogTitle>
          <DialogDescription>
            {total !== undefined ? plural(total, "linha") + " · " : ""}Valores cadastrados por chip.
            O saldo é a venda menos o custo da linha em uso.
          </DialogDescription>
        </DialogHeader>
        {!lineId && (
          <Input
            aria-label="Localizar linha"
            placeholder="Número, ICCID, IMEI ou placa"
            value={q}
            onChange={(e) => {
              setPage(0);
              setQ(financialSearch(e.target.value));
            }}
          />
        )}
        {lines.isPending && <p>Buscando linhas…</p>}
        {lines.error && <p role="alert">{lines.error.message}</p>}
        {options.error && (
          <p role="alert">Não foi possível carregar as opções de edição. {options.error.message}</p>
        )}
        {!lineId && lines.data && !lines.isError && (
          <BatchReview
            key={JSON.stringify([filter, lines.data.rows.map((r) => [r.id, r.revision])])}
            rows={lines.data.rows.filter(
              (r) => r.status === "ativo" && !r.client_id && !r.reseller_id,
            )}
            refresh={refresh}
          />
        )}
        {total === 0 && <p>Nenhuma linha encontrada.</p>}
        {assign && (
          <StockAssignment
            chip={{
              ...assign,
              client_id: null,
              vehicle_model: assign.vehicle_model ?? null,
              vehicle_plate: assign.vehicle_plate ?? null,
            }}
            onClose={() => setAssign(null)}
            onSaved={refresh}
          />
        )}
        {lines.data?.rows.map((l) => {
          const used = l.status === "ativo" && !!(l.client_id || l.reseller_id);
          const balance =
            used &&
            !l.reseller_id &&
            l.cost_cents !== null &&
            l.sale_cents !== null &&
            l.sale_cents > 0
              ? l.sale_cents - l.cost_cents
              : null;
          return (
            <article key={l.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>{l.msisdn ?? "Sem número"}</strong> · {CHIP_LABELS[l.status]}
                  <p className="text-xs text-muted-foreground">
                    ICCID {l.iccid} · {l.carrier_name} · {l.supplier_name}
                  </p>
                  <p className="text-xs break-all">
                    IMEI {l.imei || "não informado"}{" "}
                    {l.vehicle_plate && " · Placa " + l.vehicle_plate} {l.vehicle_model}
                  </p>
                </div>
                {l.status !== "descartado" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!options.data}
                    onClick={() => setEditing(l)}
                  >
                    {identify ? "Informar IMEI" : "Editar valores"}
                  </Button>
                ) : (
                  <span>Somente consulta</span>
                )}
              </div>
              {!l.client_id && !l.reseller_id && l.status === "ativo" && (
                <p className="text-xs text-muted-foreground">
                  Última conexão registrada ·{" "}
                  {l.lastConnection ? formatDateTimeBR(l.lastConnection) : "Sem informação"}
                </p>
              )}
              {!l.client_id && !l.reseller_id && l.status === "ativo" && (
                <LineDestination
                  key={l.id + ":" + l.revision}
                  id={l.id}
                  revision={l.revision}
                  current={l.destination}
                  refresh={refresh}
                />
              )}
              {l.client_id ? (
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => setCustomer(l.client_id!)}
                >
                  {l.holder}
                </button>
              ) : l.reseller_id ? (
                <Link
                  className="text-primary underline"
                  to="/revendedores/$id"
                  params={{ id: l.reseller_id }}
                >
                  {l.holder ?? "Ver revendedor"}
                </Link>
              ) : l.status === "ativo" ? (
                <Button size="sm" onClick={() => setAssign(l)}>
                  Vincular a cliente
                </Button>
              ) : (
                <span>Sem titular</span>
              )}
              <div className="flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
                <span>
                  Custo <b>{l.cost_cents === null ? "Pendente" : formatMoney(l.cost_cents)}</b>
                </span>
                {l.reseller_id ? (
                  <span>Repasse no contrato do revendedor</span>
                ) : (
                  <span>
                    Venda{" "}
                    <b>
                      {used && !l.sale_cents
                        ? "Pendente"
                        : l.sale_cents === null
                          ? "—"
                          : formatMoney(l.sale_cents)}
                    </b>
                  </span>
                )}
                {used && !l.reseller_id && (
                  <span>
                    Saldo{" "}
                    <b className={balance !== null && balance < 0 ? "text-destructive" : ""}>
                      {balance === null ? "Incompleto" : formatMoney(balance)}
                    </b>
                  </span>
                )}
                {balance !== null && balance < 0 && (
                  <span className="text-destructive">
                    Faltam {formatMoney(-balance)} para cobrir o custo.
                  </span>
                )}
                {l.fee !== null && (
                  <span>
                    Taxa <b>{formatMoney(l.fee)}</b>
                  </span>
                )}
              </div>
            </article>
          );
        })}
        {(page > 0 || (total ?? 0) > pageSize) && (
          <div className="flex justify-between items-center">
            <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            Página {page + 1} de {Math.max(1, Math.ceil((total ?? 0) / pageSize))}
            <Button
              variant="outline"
              disabled={(page + 1) * pageSize >= (total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </Button>
          </div>
        )}
        {editing && options.data && (
          <ChipFormDialog
            initial={editing}
            options={options.data}
            focusPrice={
              identify ? "imei" : editing.cost_cents === null ? "cost" : sale ? "sale" : "cost"
            }
            onClose={() => setEditing(null)}
            onSaved={refresh}
          />
        )}
        {customer && (
          <ChipCustomerDetails id={customer} onClose={() => setCustomer(null)} onSaved={refresh} />
        )}
      </DialogContent>
    </Dialog>
  );
}
