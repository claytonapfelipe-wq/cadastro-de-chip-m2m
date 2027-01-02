import {VehicleCharge} from "./VehicleCharge";
import { Equipment, Fleet } from "./Fleet";
import { useFleet } from "@/lib/use-fleet";
import { decide } from "@/lib/decision";
import { PlanTotal } from "./CustomerSummary";
import { remindFinance } from "@/lib/finance-reminder";
import { vehiclePrice, priceReview } from "@/lib/customer-summary";
import { LineStatus, billable } from "./LineStatus";
import { ownershipHint, nextDue, periods, type Period, type PlanRow } from "@/lib/service-plan";
import { todayBR } from "@/lib/chip-rules";
import { parseMoney } from "@/lib/money";
import { ChipIssues } from "./ChipIssues";
import type { ChipField } from "@/lib/quality";
import { useSearchReady } from "@/lib/use-search-ready";
import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  assignmentSearchFn,
  customersFn,
  assignChipFn,
  imeiEmUsoFn,
  changeHolderFn,
  linkedLinesFn,
  customerMonthlyTotalFn,
} from "@/lib/api/customers.functions";
import {
  assignmentSchema,
  canChangeChipHolder,
  normalizeLineSearch,
  normalizeDocument,
  type Customer,
} from "@/lib/customer-rules";
import { formatLocalDate, CHIP_LABELS } from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TriangleAlert, Users } from "lucide-react";
import { moneyToInput, formatMoney } from "@/lib/money";
import { useEdicao } from "@/lib/use-edicao";
export type CustomerIdentity = Pick<Customer, "id" | "name" | "document" | "active" | "summary">;
/** Cor do selo por situação: verde ativo, azul aguardando, âmbar cancelado. */
const CLASSE_STATUS: Record<string, string> = {
  ativo: "status-ativo",
  aguardando_ativacao: "status-aguardando_ativacao",
  em_cancelamento: "status-em_cancelamento",
  cancelado: "status-cancelado",
  reativacao_solicitada: "status-reativacao_solicitada",
  inativo: "status-inativo",
  descartado: "status-descartado",
};

function SeloStatus({ status }: { status: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        CLASSE_STATUS[status] ?? "status-inativo"
      }`}
    >
      {CHIP_LABELS[status as keyof typeof CHIP_LABELS] ?? status}
    </span>
  );
}

/**
 * Linhas do cliente.
 *
 * Pedido do dono: abaixo do cadastro aparecia uma lista enorme com todas as
 * linhas do sistema. Agora a lista mostra só as linhas **vinculadas** a este
 * cliente, e há uma busca por linha (MSISDN, ICCID, IMEI ou placa) que traz
 * só o que se procura.
 *
 * Cada linha diz se está vinculada e em que situação (ativo, cancelado,
 * descartado…), e vincular/transferir/desvincular sempre pede confirmação e
 * fica registrado no histórico pela própria função do banco.
 */
export function CustomerLines({
  destination,
  compact = false,
  customer,
  onSaved,
}: {
  destination?: { id: string; page: number } | undefined;
  compact?: boolean;
  customer: CustomerIdentity & { vehicles?: number | undefined };
  onSaved: () => void;
}) {
  const get = useServerFn(linkedLinesFn);
  const fleetState = useFleet(customer.id);
  const [expanded, expand] = useState("");
  const [linking, link] = useState(false);
  function lineRow(
    id: string,
    vehicle: string,
    plate: string,
    phone: string,
    model: string,
    status: string,
    own = false,
  ) {
    return (
      <button
        type="button"
        className="cb-line"
        key={id}
        aria-expanded={expanded === id}
        onClick={() => expand(expanded === id ? "" : id)}
      >
        <span>
          <b>{vehicle || "Não informado"}</b>
          <small>{plate || "Sem placa"}</small>
        </span>
        <span>{phone || "Sem número"}</span>
        <span>{model ? model + " · " + fleetState.tech(model) : "A conferir"}</span>
        <span>{own ? "Cliente" : "CarBlock"}</span>
        <span>
          {status === "ativo" ? (
            <span className="cb-chip cb-ok">Ativa</span>
          ) : (
            <SeloStatus status={status} />
          )}
        </span>
        <span>{expanded === id ? "⌄" : "›"}</span>
      </button>
    );
  }
  const search = useServerFn(assignmentSearchFn);

  const change = useServerFn(changeHolderFn);

  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [searchPage, setSearchPage] = useState(0);
  const [pending, setPending] = useState<{
    field?: ChipField | "mode";
    line: AssignmentChip;
    mode: "link" | "unlink" | "transfer";
  } | null>(null);

  const linked = useQuery({
    queryKey: ["customer-details", customer.id, "linked", page],
    queryFn: () => get({ data: { id: customer.id, page } }),
  });

  useEffect(() => {
    if (destination) {
      setPage(destination.page);
      expand(destination.id);
    }
  }, [destination]);
  useEffect(() => {
    if (destination && expanded === destination.id && page === destination.page && linked.data) {
      const el = document.getElementById("review-line-" + expanded);
      el?.scrollIntoView?.({ block: "center" });
      el?.focus({ preventScroll: true });
    }
  }, [destination, expanded, page, linked.data]);
  const getMonthly = useServerFn(customerMonthlyTotalFn);
  const paginated = (linked.data?.total ?? 0) > 25;
  const allPages = useQuery({
    queryKey: ["customer-details", customer.id, "monthly"],
    queryFn: () => getMonthly({ data: { id: customer.id } }),
    enabled: paginated,
    staleTime: 60_000,
  });
  const monthly = !customer.active
    ? 0
    : paginated
      ? allPages.data
      : linked.data?.rows.reduce(
          (sum, line) => sum + (billable(line, customer.active) ? (line.sale_cents ?? 0) : 0),
          0,
        );

  // A busca só roda quando há algo digitado: assim a tela não abre com a
  // base inteira listada, que era justamente o incômodo.
  const normalized = normalizeLineSearch(q);
  const ready = useSearchReady(normalized);
  const encontrados = useQuery({
    queryKey: ["assignment-search", normalized, searchPage],
    queryFn: () => search({ data: { q: normalized, page: searchPage } }),
    enabled: ready && normalized.length >= 2,
  });

  const m = useMutation({
    mutationFn: async () => {
      if (!pending) throw new Error("Selecione uma linha.");
      return change({
        data: {
          chip: pending.line.id,
          revision: pending.line.revision,
          expected: pending.line.client_id ?? null,
          customer: null,
        },
      });
    },
    onError: (e) => saveFeedback.error(e),
    onSuccess: () => {
      saveFeedback.success("Vínculo da linha atualizado.");
      setPending(null);
      onSaved();
    },
  });

  function begin(line: AssignmentChip, mode: "link" | "unlink" | "transfer") {
    m.reset();
    setPending({ line, mode });
  }

  return (
    <section
      className={compact ? "space-y-3" : "space-y-4 border-t pt-4"}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      {!compact && (
        <Fleet key={customer.id} state={fleetState} active={customer.active} monthly={monthly} />
      )}
      {/* ---------------- vinculadas ---------------- */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-lg">
            {compact
              ? plural(customer.vehicles ?? 0, "veículo vinculado", "veículos vinculados")
              : "Veículos e linhas"}
          </h2>
          {customer.active && (
            <Button
              className={
                compact
                  ? "bg-emerald-700 hover:bg-emerald-800 text-white h-10 px-4 text-sm"
                  : undefined
              }
              type="button"
              size="sm"
              onClick={(e) => {
                if (compact) {
                  link(!linking);
                  return;
                }
                e.currentTarget
                  .closest("section")
                  ?.querySelector<HTMLInputElement>("#holder-search")
                  ?.focus();
              }}
            >
              {compact && linking ? "Fechar busca" : "+ Vincular chip"}
            </Button>
          )}
          {!compact && <span>{plural(linked.data?.total ?? 0, "linha")}</span>}
        </div>

        {(!compact || linking) && (
          <>
            {/* ---------------- busca ---------------- */}
            <div className="space-y-2 border-t pt-3">
              <h2 className="font-semibold">Buscar linha para vincular</h2>
              <p className="text-xs text-muted-foreground">
                Digite o número, o ICCID, o IMEI ou a placa. A lista só aparece depois da busca.
              </p>
              <Label htmlFor="holder-search">Buscar</Label>
              <Input
                id="holder-search"
                placeholder="Ex.: 5511999…, 89555…, IMEI, placa"
                value={q}
                maxLength={100}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSearchPage(0);
                }}
              />

              {normalized.length >= 2 && encontrados.isPending && (
                <p className="text-sm text-muted-foreground">Procurando…</p>
              )}
              {encontrados.error && (
                <p className="text-sm text-destructive">{encontrados.error.message}</p>
              )}
              {normalized.length >= 2 &&
                encontrados.data?.rows.length === 0 &&
                !encontrados.isPending && (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma linha encontrada para “{q.trim()}”.
                  </p>
                )}

              <div className="space-y-2">
                {normalized.length >= 2 &&
                  encontrados.data?.rows.map((l) => {
                    const desteCliente = l.client_id === customer.id;
                    return (
                      <div
                        key={l.id}
                        id={"review-line-" + l.id}
                        tabIndex={-1}
                        className="rounded-lg border p-2 text-sm focus:ring-2 focus:ring-amber-500"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex flex-wrap items-center gap-2">
                            <strong className="tabular-nums">{l.msisdn ?? "—"}</strong>
                            <SeloStatus status={l.status} />
                            <Badge variant={desteCliente ? "secondary" : "outline"}>
                              {l.reseller_id
                                ? "Com revendedor"
                                : desteCliente
                                  ? "já vinculada a este cliente"
                                  : l.client_id
                                    ? "vinculada a outro cliente"
                                    : "sem vínculo — disponível"}
                            </Badge>
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                              !!l.reseller_id ||
                              !canChangeChipHolder(l.status) ||
                              !customer.active ||
                              m.isPending
                            }
                            onClick={() => begin(l, "link")}
                          >
                            {desteCliente
                              ? "Editar linha"
                              : l.client_id
                                ? "Transferir para este cliente"
                                : "Vincular"}
                          </Button>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {l.sale_cents ? formatMoney(l.sale_cents) + "/mês" : "Sem mensalidade"} ·
                          ICCID {l.iccid}
                          {l.imei ? ` · IMEI ${l.imei}` : ""}
                        </p>
                      </div>
                    );
                  })}
              </div>

              {normalized.length >= 2 && (encontrados.data?.total ?? 0) > 25 && (
                <div className="flex items-center justify-between">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!searchPage}
                    onClick={() => setSearchPage((p) => p - 1)}
                  >
                    Anterior
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {encontrados.data?.total ?? 0} linhas · página {searchPage + 1}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={(searchPage + 1) * 25 >= (encontrados.data?.total ?? 0)}
                    onClick={() => setSearchPage((p) => p + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
        {linked.isPending && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {linked.error && <p className="text-sm text-destructive">{linked.error.message}</p>}
        {linked.data?.rows.length === 0 && (!compact || !fleetState.data?.lines.length) && (
          <p className="text-sm text-muted-foreground">
            Nenhuma linha vinculada a este cliente ainda. Use a busca abaixo para vincular.
          </p>
        )}

        {compact && (
          <div className="cb-table">
            <div className="cb-line cb-th">
              <span>Veículo e placa</span>
              <span>Linha</span>
              <span>Rastreador</span>
              <span>Propriedade</span>
              <span>Situação</span>
            </div>
            {linked.data?.rows.map((l) =>
              lineRow(
                l.id,
                l.vehicle_model ?? "",
                l.vehicle_plate ?? "",
                l.msisdn ?? "",
                l.tracker_model ?? "",
                l.status,
              ),
            )}
            {page === 0 &&
              fleetState.data?.lines.map((l) =>
                lineRow(
                  l.id,
                  l.vehicle,
                  l.plate,
                  l.phone,
                  l.model,
                  customer.active ? "ativo" : "inativo",
                  true,
                ),
              )}
          </div>
        )}
        <div className="space-y-2">
          {linked.data?.rows
            .filter((l) => !compact || expanded === l.id)
            .map((l) => (
              <div
                key={l.id}
                id={"review-line-" + l.id}
                tabIndex={-1}
                className="rounded-lg border p-2 text-sm focus:ring-2 focus:ring-amber-500"
              >
                <Equipment
                  state={fleetState}
                  id={l.id}
                  model={l.tracker_model ?? ""}
                  active={customer.active && l.status === "ativo"}
                />
                <LineStatus line={l} active={customer.active} />
                <div className="my-2 flex flex-wrap items-center gap-2">
                  <strong>
                    {l.vehicle_model || "Veículo não informado"} · {l.vehicle_plate || "Sem placa"}
                  </strong>
                  {l.tracker_mode === "locacao" ? (
                    <span className="rounded-md bg-blue-50 px-2 py-1 font-medium text-blue-800">
                      Locação · Carblock · Devolução obrigatória
                    </span>
                  ) : l.tracker_mode === "compra" ? (
                    <span className="rounded-md bg-emerald-50 px-2 py-1 font-medium text-emerald-800">
                      Compra · Rastreador do cliente
                    </span>
                  ) : customer.active && l.status === "ativo" ? (
                    <button
                      className="rounded bg-amber-100 p-2 text-amber-900 underline"
                      onClick={() => {
                        m.reset();
                        setPending({ line: l, field: "mode", mode: "link" });
                      }}
                    >
                      Clique aqui para informar compra ou locação do rastreador
                    </button>
                  ) : (
                    <Badge>Compra ou locação não informada</Badge>
                  )}
                </div>
                {billable(l, customer.active) && l.plan_months && l.plan_due && (
                  <p className="mb-2 text-sm">
                    {periods[l.plan_months as Period]} · {formatMoney(l.plan_cents)} · Equivalente
                    mensal {formatMoney(l.sale_cents)}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!customer.active}
                      onClick={() => begin(l, "link")}
                    >
                      Gerenciar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={m.isPending || !["ativo", "aguardando_ativacao"].includes(l.status)}
                      title={
                        ["ativo", "aguardando_ativacao"].includes(l.status)
                          ? undefined
                          : "A transferência exige uma linha ativa ou aguardando ativação."
                      }
                      onClick={() => begin(l, "transfer")}
                    >
                      Transferir
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={m.isPending}
                      onClick={() => begin(l, "unlink")}
                    >
                      Desvincular
                    </Button>
                  </span>
                </div>
                {l.status === "ativo" && (
                  <ChipIssues
                    line={{ ...l, status: l.status }}
                    active={customer.active}
                    disabled={m.isPending}
                    edit={(field) => {
                      m.reset();
                      setPending({ line: l, mode: "link", field });
                    }}
                  />
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  IMEI {l.imei ?? "—"}
                  {l.tracker_model && (
                    <span className="break-words"> · Rastreador {l.tracker_model}</span>
                  )}
                  {l.installation_date && <> · Instalação {formatLocalDate(l.installation_date)}</>}
                  {l.installation_technician && (
                    <span className="break-words"> · Técnico {l.installation_technician}</span>
                  )}
                  <br />
                  Compra {formatLocalDate(l.purchase_date)} · Ativação{" "}
                  {formatLocalDate(l.activation_date)}
                  <br />
                  Vinculada em {l.linked_at ? formatDateTimeBR(l.linked_at) : "data não registrada"}
                </p>
              </div>
            ))}
        </div>

        {(linked.data?.total ?? 0) > 25 && (
          <div className="flex justify-between">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!page}
              onClick={() => setPage((p) => p - 1)}
            >
              Anterior
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={(page + 1) * 25 >= (linked.data?.total ?? 0)}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        )}
      </div>

      {compact &&
        (fleetState.data?.lines.some((l) => l.id === expanded) ||
          linking ||
          fleetState.isError) && (
          <Fleet key={customer.id} state={fleetState} active={customer.active} monthly={monthly} />
        )}
      {!compact && linked.data && linked.data.total > 0 && (
        <section className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm">
          <h3 className="font-semibold">Veículos vinculados</h3>
          {linked.data.rows.map((line) => (
            <div
              key={line.id}
              className="grid gap-1 break-all rounded-lg border bg-background p-3 sm:grid-cols-2"
            >
              <strong>Placa · {line.vehicle_plate || "Sem placa"}</strong>
              <span>IMEI · {line.imei || "—"}</span>
              <span>Chip · {line.msisdn || "—"}</span>
              <span>ICCID · {line.iccid}</span>
            </div>
          ))}
          {linked.data.total > 25 && <p>Página {page + 1} · Use a paginação das linhas acima.</p>}
          <p className="font-medium">
            Total de linhas CarBlock · {linked.data.total} · Equivalente mensal ativo ·{" "}
            {monthly == null
              ? allPages.isError
                ? "Indisponível"
                : "Calculando…"
              : formatMoney(monthly)}
          </p>
        </section>
      )}
      {/* ---------------- confirmação ---------------- */}
      {pending &&
        (pending.mode === "unlink" ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !m.isPending) setPending(null);
            }}
          >
            <DialogContent>
              {pending.line.tracker_mode === "locacao" && (
                <p>Locação · Confirme a devolução do rastreador da Carblock.</p>
              )}
              <DialogHeader>
                <DialogTitle>Desvincular linha?</DialogTitle>
                <DialogDescription>
                  {pending.line.msisdn} · ICCID {pending.line.iccid} deixará de pertencer a{" "}
                  {customer.name}. O histórico será mantido.
                </DialogDescription>
              </DialogHeader>
              {m.error && <p role="alert">{m.error.message}</p>}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={m.isPending}
                  onClick={() => setPending(null)}
                >
                  Não
                </Button>
                <Button type="button" disabled={m.isPending} onClick={() => m.mutate()}>
                  Sim, desvincular
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : (
          <AssignmentDialog
            chip={pending.line}
            focusField={pending.field}
            transfer={pending.mode === "transfer"}
            target={customer}
            onSaved={onSaved}
            onClose={() => setPending(null)}
          />
        ))}
    </section>
  );
}
export type AssignmentChip = PlanRow & {
  carriers?: { name: string } | null;
  carrier_name?: string;
  status: string;
  id: string;
  revision: number;
  client_id: string | null;
  msisdn: string | null;
  iccid: string;
  vehicle_model: string | null;
  vehicle_plate: string | null;
  tracker_model?: string | null | undefined;
  installation_date?: string | null;
  installation_technician?: string | null;
  imei?: string | null;
  sale_cents?: number | null;
};
export function AssignmentDialog({
  focusField,
  createCustomer,
  chip,
  transfer,
  target,
  onClose,
  onSaved,
}: {
  focusField?: ChipField | "mode" | undefined;
  chip: AssignmentChip;
  transfer: boolean;
  target?: CustomerIdentity;
  createCustomer?: (onCreated: (customer: CustomerIdentity) => void) => React.ReactNode;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(assignChipFn);
  const list = useServerFn(customersFn);
  const [q, setQ] = useState("");
  const [id, setId] = useState(transfer ? "" : (target?.id ?? ""));
  const [created, setCreated] = useState<CustomerIdentity>();
  const choose = transfer || !target;
  const editing = !choose && chip.client_id === target?.id;
  const moving = transfer || (!editing && !!chip.client_id);
  const [model, setModel] = useState(chip.vehicle_model ?? "");
  const [plate, setPlate] = useState(chip.vehicle_plate ?? "");
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const term = /^[0-9./ -]+$/.test(q) ? normalizeDocument(q) : q.trim();
  const ready = useSearchReady(term);
  function changePage(next: number) {
    setId("");
    setPage(next);
  }
  const options = useQuery({
    queryKey: ["customer-options", term, page],
    enabled: choose && ready,
    queryFn: () => list({ data: { q: term, status: "ativos", page } }),
  });

  // Aviso, não trava: se o IMEI já está em outro chip, a pessoa vê quais são
  // e decide. A regra do sistema é não barrar correção.
  const [trackerModel, setTrackerModel] = useState(editing ? (chip.tracker_model ?? "") : "");
  const [installed, setInstalled] = useState(editing ? (chip.installation_date ?? "") : "");
  const [technician, setTechnician] = useState(editing ? (chip.installation_technician ?? "") : "");
  const hasInstallation =
    trackerModel.trim() ||
    installed ||
    technician.trim() ||
    (editing && (chip.tracker_model || chip.installation_date || chip.installation_technician));
  const [imei, setImei] = useState(chip.imei ?? "");
  const [sale, setSale] = useState(
    moneyToInput(editing ? (chip.plan_cents ?? chip.sale_cents) : vehiclePrice[1]),
  );
  const [mode, setMode] = useState(
    editing ? (chip.tracker_mode ?? (chip.plan_months ? "pendente" : "")) : "",
  );
  const [months, setMonths] = useState<Period>(((editing && chip.plan_months) || 1) as Period);
  const [start, setStart] = useState(editing ? (chip.plan_start ?? "") : todayBR());
  const [first, setFirst] = useState(editing ? (chip.plan_due ?? "") : "");
  const due = first || start;
  const cents = parseMoney(sale);
  const legacy = editing && !chip.plan_months && !mode && !start && !first && months === 1;

  // Avisa se outro colaborador está com este mesmo chip aberto.
  const edicao = useEdicao("chip", chip.id);
  const checarImei = useServerFn(imeiEmUsoFn);
  const imeiUso = useQuery({
    queryKey: ["imei-em-uso", imei, chip.id],
    queryFn: () => checarImei({ data: { imei, chip: chip.id } }),
    enabled: imei.replace(/[^0-9]/g, "").length >= 8,
    staleTime: 30_000,
  });
  const data = {
    chip: chip.id,
    revision: chip.revision,
    expected: chip.client_id,
    customer: id,
    model,
    plate,
    imei,
    ...(hasInstallation
      ? {
          installation: {
            ...(trackerModel.trim() && { trackerModel: trackerModel.trim() }),
            ...(installed && { date: installed }),
            ...(technician.trim() && { technician: technician.trim() }),
          },
        }
      : {}),
    sale,
    ...(!legacy && (mode === "compra" || mode === "locacao" || mode === "pendente")
      ? { plan: { mode: mode as "compra" | "locacao" | "pendente", months, start, due } }
      : {}),
    currentSale: Boolean(chip.sale_cents),
    confirm: true as const,
  };
  const m = useMutation({
    mutationFn: () => act({ data }),
    onSuccess: () => {
      saveFeedback.success("Vínculo do chip salvo.");
      if (!editing) void remindFinance(id, months);
      onSaved();
      onClose();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setError(e.message);
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[94dvh] grid-cols-1 overflow-y-auto sm:max-w-xl lg:left-auto lg:right-0 lg:translate-x-0 lg:rounded-r-none"
        onOpenAutoFocus={(event) => {
          if (!editing || !focusField || !(event.target instanceof HTMLElement)) return;
          const id = focusField === "vehicle_plate" ? "vehicle-plate" : `chip-${focusField}`;
          const input = event.target.querySelector<HTMLInputElement>(`#${id}`);
          if (input) {
            event.preventDefault();
            input.focus();
            input.scrollIntoView?.({ block: "center" });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar linha" : moving ? "Transferir chip" : "Vincular chip"}
          </DialogTitle>
          <DialogDescription>
            {chip.msisdn} · ICCID {chip.iccid}
            <br />
            {target && (
              <>
                {transfer ? "Origem" : "Cliente"} · {target.name} · {target.document}
              </>
            )}
            {moving && (
              <strong className="block">
                Ao confirmar, a linha sai do cliente anterior. Confira o valor e o veículo.
              </strong>
            )}
          </DialogDescription>
        </DialogHeader>
        {edicao.outroMexendo && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertDescription>
              <span className="flex items-start gap-2">
                <Users className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>{edicao.quem}</strong> também está com esta linha aberta (
                  {edicao.segundos}s). Se ele estiver vinculando, espere ele terminar ou vá para a
                  próxima para não refazer o mesmo trabalho.
                </span>
              </span>
            </AlertDescription>
          </Alert>
        )}

        {choose && (
          <>
            {createCustomer?.((c) => {
              setPage(0);
              setCreated(c);
              setId(c.id);
              setQ("");
            })}
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                changePage(0);
              }}
              maxLength={100}
              placeholder="Buscar cliente de destino"
              aria-label="Buscar cliente de destino"
            />
            <Select value={id} onValueChange={setId}>
              <SelectTrigger aria-label="Cliente de destino">
                <SelectValue placeholder="Selecione o novo cliente" />
              </SelectTrigger>
              <SelectContent>
                {created && !q && (
                  <SelectItem value={created.id}>
                    {created.name} · {created.document}
                  </SelectItem>
                )}
                {options.data?.rows
                  .filter((c) => c.id !== chip.client_id && (q || c.id !== created?.id))
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} · {c.document}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {options.isPending && <p role="status">Buscando clientes…</p>}
            {options.data &&
              options.data.total <= options.data.pageSize &&
              options.data.rows.every((c) => c.id === chip.client_id) &&
              !(created && !q) && <p>Nenhum cliente ativo encontrado.</p>}
            {(page > 0 || (options.data && options.data.total > options.data.pageSize)) && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!page || m.isPending}
                  onClick={() => changePage(page - 1)}
                >
                  Anterior
                </Button>
                <span className="text-sm">Página {page + 1}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    m.isPending ||
                    !options.data ||
                    (page + 1) * options.data.pageSize >= options.data.total
                  }
                  onClick={() => changePage(page + 1)}
                >
                  Próxima
                </Button>
              </div>
            )}
            {options.error && <p role="alert">{options.error.message}</p>}
          </>
        )}
        <Label htmlFor="chip-imei">IMEI do aparelho</Label>
        <Input
          id="chip-imei"
          value={imei}
          maxLength={32}
          inputMode="numeric"
          placeholder="15 dígitos, se tiver em mãos"
          onChange={(e) => setImei(e.target.value)}
        />
        {imeiUso.data && imeiUso.data.em_uso > 0 && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertDescription>
              <span className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Este IMEI já está em {imeiUso.data.em_uso}{" "}
                  {imeiUso.data.em_uso === 1 ? "outro chip" : "outros chips"}:{" "}
                  {imeiUso.data.chips
                    .slice(0, 3)
                    .map((c) => c.msisdn ?? c.iccid)
                    .join(", ")}
                  {imeiUso.data.chips.length > 3 ? "…" : ""}. Confira se é o aparelho certo antes de
                  salvar — o sistema não bloqueia.
                </span>
              </span>
            </AlertDescription>
          </Alert>
        )}
        <fieldset className="min-w-0 space-y-2 rounded-xl border p-3">
          <legend className="px-1 text-sm font-semibold">Instalação · dados opcionais</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="tracker-model">Modelo do rastreador</Label>
              <Input
                id="tracker-model"
                placeholder="Ex.: J16"
                maxLength={120}
                value={trackerModel}
                onChange={(e) => setTrackerModel(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="tracker-installed">Data de instalação</Label>
              <Input
                id="tracker-installed"
                type="date"
                value={installed}
                onChange={(e) => setInstalled(e.target.value)}
              />
            </div>
          </div>
          <Label htmlFor="tracker-technician">Técnico responsável pela instalação</Label>
          <Input
            id="tracker-technician"
            maxLength={120}
            value={technician}
            onChange={(e) => setTechnician(e.target.value)}
          />
        </fieldset>
        <Label htmlFor="vehicle-model">Modelo do veículo</Label>
        <Input
          id="vehicle-model"
          value={model}
          maxLength={120}
          onChange={(e) => setModel(e.target.value)}
        />
        <Label htmlFor="vehicle-plate">Placa</Label>
        <Input
          id="vehicle-plate"
          value={plate}
          maxLength={9}
          onChange={(e) => setPlate(e.target.value)}
        />
        <fieldset
          className={
            focusField === "mode"
              ? "space-y-2 rounded-lg border-2 border-amber-500 p-3"
              : "space-y-2"
          }
        >
          {chip.status === "aguardando_ativacao" && !editing && (
            <p className="rounded-lg bg-accent p-3 text-sm">
              Ao confirmar o vínculo, a linha ficará ativa no sistema com a data de hoje (
              {formatLocalDate(todayBR())}). Confirme a ativação com a operadora.
            </p>
          )}
          <legend className="font-semibold">Modalidade do rastreador · compra ou locação</legend>
          {focusField === "mode" && (
            <p className="bg-amber-50 text-amber-950 p-2">
              Clique abaixo para indicar de quem é o rastreador. Confira as datas e salve o vínculo.
            </p>
          )}
          {moving && chip.tracker_mode === "locacao" && (
            <p>Confirme o destino do rastreador da Carblock antes da transferência.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {(["compra", "locacao", "pendente"] as const).map((value) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 ${mode === value ? "border-blue-600 bg-blue-50 text-blue-950" : ""}`}
              >
                <input
                  type="radio"
                  name="tracker-mode"
                  id={value === "compra" ? "chip-mode" : undefined}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                />
                <span>
                  <strong>
                    {value === "pendente"
                      ? "Não informado"
                      : value === "compra"
                        ? "Compra"
                        : "Locação"}
                  </strong>
                  <span className="block text-xs">
                    {value === "pendente"
                      ? "Conferir posteriormente"
                      : value === "compra"
                        ? "Rastreador do cliente"
                        : "Rastreador da Carblock"}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {mode === "pendente" && (
            <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-950">
              Confirme a propriedade antes de solicitar devolução.{" "}
              {ownershipHint(
                typeof cents === "number" ? Math.round(cents / months) : 0,
                chip.carrier_name ?? chip.carriers?.name,
              )}
            </p>
          )}
          {mode === "locacao" && (
            <p className="rounded-lg bg-blue-50 p-2 text-sm text-blue-900">
              Solicitar devolução ao encerrar o serviço.
            </p>
          )}
          {legacy && (
            <p className="text-sm">
              Vínculo anterior sem plano confirmado. Confira a modalidade e a data de ativação.
            </p>
          )}
        </fieldset>
        <h3 className="font-semibold">Plano de pagamento</h3>
        <PlanTotal
          linesOnly
          data={choose ? options.data?.rows.find((row) => row.id === id)?.summary : target?.summary}
        />
        <p className="text-xs text-amber-700">
          {priceReview(typeof cents === "number" ? cents : null, months)}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="period">Periodicidade</Label>
            <select
              id="period"
              className="h-10 w-full rounded-lg border bg-background px-2"
              value={months}
              onChange={(e) => {
                setMonths(Number(e.target.value) as Period);
                setSale(moneyToInput(vehiclePrice[Number(e.target.value) as Period]));
              }}
            >
              {Object.entries(periods).map(([n, title]) => (
                <option key={n} value={n}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <div>
            {focusField === "sale" && (
              <p className="bg-amber-50 text-amber-950 p-2">
                Clique no valor abaixo e confira o total do período escolhido.
              </p>
            )}
            <Label htmlFor="chip-sale">
              {months === 1
                ? "Mensalidade"
                : months === 3
                  ? "Valor do trimestre"
                  : months === 6
                    ? "Valor do semestre"
                    : "Valor anual"}{" "}
              (R$) *
            </Label>
            <Input
              id="chip-sale"
              className={focusField === "sale" ? "ring-2 ring-amber-500" : ""}
              value={sale}
              inputMode="decimal"
              maxLength={20}
              placeholder="Ex.: 35,00"
              onChange={(e) => setSale(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="plan-start">Ativação do plano</Label>
            <Input
              id="plan-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="plan-due">Primeiro vencimento</Label>
            <Input
              id="plan-due"
              type="date"
              min={start}
              value={due}
              onChange={(e) => setFirst(e.target.value)}
            />
          </div>
        </div>
        <VehicleCharge customer={id} chip={chip.id} months={months} cents={cents}/>
        <div className="rounded-lg bg-muted p-3 text-sm" aria-live="polite">
          Equivalente mensal{" "}
          <strong>
            {typeof cents === "number" && cents > 0 ? formatMoney(Math.round(cents / months)) : "—"}
          </strong>
          {due && <p>Próximo vencimento {formatLocalDate(nextDue(due, months, todayBR()))}</p>}
          <p className="text-xs">
            Previsão interna. Ajuste o primeiro vencimento se o plano começar a pagar depois da
            ativação.
          </p>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={m.isPending} onClick={onClose}>
            Voltar
          </Button>
          <Button
            type="button"
            disabled={m.isPending || !id}
            onClick={async () => {
              if (!legacy && (!mode || !start || !due || due < start)) {
                setError("Selecione a modalidade e confira as datas de ativação e vencimento.");
                return;
              }
              if (
                months === 1 &&
                typeof cents === "number" &&
                cents < 3500 &&
                (!editing || chip.sale_cents !== cents || (chip.plan_months ?? 1) !== 1)
              ) {
                setError("O mínimo mensal é R$ 35,00 por veículo.");
                return;
              }
              const r = assignmentSchema.safeParse(data);
              if (!r.success) {
                setError(r.error.issues[0]?.message ?? "Dados inválidos");
                return;
              }
              if (!sale.trim()) {
                setError("Informe o valor contratado.");
                return;
              }
              setError("");
              if (!editing) {
                const name =
                  target?.id === id
                    ? target.name
                    : created?.id === id
                      ? created.name
                      : options.data?.rows.find((c) => c.id === id)?.name;
                if (!name) {
                  setError("Selecione o cliente novamente.");
                  return;
                }
                if (
                  !(await decide(
                    (moving ? "Transferir" : "Vincular") +
                      " a linha " +
                      (chip.msisdn || chip.iccid) +
                      " para " +
                      name +
                      "?",
                    [
                      "ICCID " + chip.iccid,
                      plate && "Placa " + plate,
                      "Valor contratado R$ " + sale,
                      moving && "A linha sairá do titular atual.",
                      chip.status === "aguardando_ativacao" && "A linha será ativada hoje.",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ))
                )
                  return;
              }
              m.mutate();
            }}
          >
            {m.isPending
              ? "Salvando…"
              : editing
                ? "Salvar alterações"
                : moving
                  ? "Salvar e transferir"
                  : "Salvar e vincular"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
