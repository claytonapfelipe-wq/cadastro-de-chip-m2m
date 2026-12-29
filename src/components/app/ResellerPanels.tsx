import {decide} from "@/lib/decision";
import { fleetComparison } from "@/lib/reseller-contracts";
import { formatDateTimeBR } from "@/lib/datetime";
import { Link } from "@tanstack/react-router";
import { resellersFn } from "@/lib/api/resellers.functions";
import { transferLineFn } from "@/lib/api/reseller-operations.functions";
import { matchesLine, lineStates } from "@/lib/reseller-contracts";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import {ResellerReview} from "./ResellerReview";
import {monthReviewFn} from "@/lib/api/reseller-operations.functions";
import { LineHistory } from "./LineHistory";
import { saveFeedback } from "@/lib/save-feedback";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  Loader2,
  Save,
  TrendingUp,
} from "lucide-react";
import {
  resellerDetailFn,
  addResellerMovementFn,
  setResellerChipsFn,
  saveResellerChargesFn,
  availableChipsFn,
  linkedResellerChipsFn,
  resellerChargesFn,
  resellerMovementsFn,
} from "@/lib/api/reseller-operations.functions";
import { fecharContagemFn } from "@/lib/api/resellers.functions";
import { listServiceCatalogFn } from "@/lib/api/settings.functions";
import { toast } from "sonner";
import { ClipboardCheck } from "lucide-react";
import type { ResellerDetail } from "@/lib/reseller-contracts";
import { computeLateCharges, holderDescription } from "@/lib/reseller-contracts";
import {
  formatBRL,
} from "@/lib/reseller-calculator";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ResellerInvoiceHistory } from "@/components/app/ResellerInvoices";
import { useMonthInvoices } from "./ResellerMonth";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";

/* ------------------------------------------------------------------ */
/* Painéis do revendedor: indicadores, movimentação, chips e serviços  */
/* ------------------------------------------------------------------ */

export function ResellerPanels({
  resellerId,
  onChanged,
  competence,
  section,
  competenceOnChange,
}: {
  resellerId: string;
  onChanged: () => void;
  competence: string;
  section: string;
  competenceOnChange: (c: string) => void;
}) {
  const detalhe = useServerFn(resellerDetailFn);
  const q = useQuery({
    queryKey: ["reseller-detail", resellerId, competence],
    queryFn: () => detalhe({ data: { reseller: resellerId, competence } }),
    refetchInterval: 30000,
  });

  const d = q.data;
  const fleet = d && fleetComparison(d.vehicles,d.entered_month,d.left_month,d.previous_invoiced);

  return (
    <div className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-base font-semibold">{section}</h3>
        {section!=="Chips" && section!=="Serviços" && <div className="space-y-1">
          <Label htmlFor="p-comp" className="text-xs">
            Competência
          </Label>
          <Input
            id="p-comp"
            type="month"
            value={competence}
            onChange={(e) => competenceOnChange(e.target.value)}
            className="h-9 w-40"
          />
        </div>}
      </div>

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-1 inline size-3 animate-spin" />
          Carregando indicadores…
        </p>
      ) : q.error ? (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
        </Alert>
      ) : d ? (
        <>
          {(section==="Resumo e fechamento"||section==="Veículos") && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Saldo do mês" value={String(d.vehicles)} hint={`base ${d.base_vehicles}`} />
            <MiniStat
              label="Entraram no mês"
              value={`+${d.entered_month}`}
              hint="veículos"
              tone="positivo"
            />
            <MiniStat
              label="Saíram no mês"
              value={`-${d.left_month}`}
              hint="veículos"
              tone="negativo"
            />
            <MiniStat label="Saldo inicial" value={String(fleet?.opening)} hint="antes dos lançamentos" />
          </div>}

          {fleet && (section==="Resumo e fechamento"||section==="Veículos") && (
            <div className="rounded-lg border p-3 text-sm">
              <strong>{d.previous_invoiced===null?"Mês anterior · saldo calculado":"Mês anterior · quantidade faturada"} {fleet.previous}</strong>
              <span> · Variação {fleet.change>0?"+":""}{fleet.change} · Previsão contratual dos veículos em {competence} {formatBRL(d.vehicles_cents)} {d.minimum_applied?"(mínimo aplicado)":""}</span>
              {fleet.mismatch&&<p role="alert" className="font-medium text-destructive">O saldo inicial difere da fatura anterior. Confira a base contratada antes de fechar.</p>}
              {d.invoiced_vehicles!==null&&<p>Quantidade registrada na fatura deste mês · {d.invoiced_vehicles}</p>}
            </div>
          )}
          {(section==="Resumo e fechamento"||section==="Chips") && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Chips do revendedor" value={String(d.chips.total)} hint="vinculados" />
            <MiniStat label="Chips ativos" value={String(d.chips.ativos)} hint="em operação" />
            <MiniStat label="Cancelados" value={String(d.chips.cancelados)} hint="encerrados" />
            <MiniStat label="Sem uso" value={String(d.chips.sem_uso)} hint="aguardando ou inativos" />
          </div>}

          {section==="Resumo e fechamento" && <>
          <div className="rounded-md bg-muted p-3 text-sm">
            <div className="flex justify-between">
              <span>
                Veículos ({d.vehicles})
                {d.pricing_mode === "unitario" && d.vehicle_unit_cents > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    × {formatBRL(d.vehicle_unit_cents)}
                  </span>
                )}
              </span>
              <span>{formatBRL(d.vehicles_cents)}</span>
            </div>
            {d.minimum_applied && (
              <p className="text-xs text-muted-foreground">Mínimo mensal aplicado.</p>
            )}
            <div className="flex justify-between">
              <span>Serviços adicionais</span>
              <span>{formatBRL(d.services_cents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Chips M2M faturáveis</span>
              <span>{formatBRL(d.chips_cents)}</span>
            </div>
            <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
              <span>Previsão sem taxas de movimentação</span>
              <span>{formatBRL(d.total_cents)}</span>
            </div>
          </div>

          <FecharContagem key={competence} resellerId={resellerId} competence={competence} onDone={onChanged} /></>}

          {section==="Veículos" && <MovementPanel key={resellerId+competence} lockedThrough={d.locked_through}
            resellerId={resellerId}
            competence={competence}
            vehicles={d.vehicles}
            onChanged={onChanged}
          />}
          {section==="Chips" && <ChipsPanel key={resellerId} resellerId={resellerId} onChanged={onChanged} />}
          {section==="Serviços" && <ServicesPanel key={resellerId} resellerId={resellerId} onChanged={onChanged} />}
          {section==="Histórico e pagamentos" && <><ResellerInvoiceHistory resellerId={resellerId} />
          <LatePanel detail={d} /></>}
        </>
      ) : null}
    </div>
  );
}

function MiniStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "positivo" | "negativo";
}) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`text-xl font-bold ${
          tone === "positivo" ? "text-emerald-600" : tone === "negativo" ? "text-destructive" : ""
        }`}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function MovementPanel({
  resellerId,
  competence,
  vehicles,
  lockedThrough,
  onChanged,
}: {
  resellerId: string;
  competence: string;
  vehicles: number;
  lockedThrough: string | null;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const mover = useServerFn(addResellerMovementFn);
  const historico = useServerFn(resellerMovementsFn);
  const [kind, setKind] = useState<"entrada" | "saida">("entrada");
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState("");
  const [erro, setErro] = useState("");

  const [confirmed, setConfirmed] = useState<number | null>(null);
  const valid =
    Number.isInteger(qty) && qty > 0 && qty <= 10000 && (kind === "entrada" || qty <= vehicles);
  const after = vehicles + (kind === "entrada" ? qty : -qty);
  const hist = useQuery({
    queryKey: ["reseller-movements", resellerId, competence],
    queryFn: () => historico({ data: { reseller: resellerId, competence } }),
  });

  const m = useMutation({
    mutationFn: () =>
      mover({
        data: {
          reseller: resellerId,
          competence,
          kind,
          quantity: qty,
          expected: confirmed ?? vehicles,
          reason,
          notes: "",
        },
      }),
    onSuccess: () => {
      saveFeedback.success("Movimentação registrada.");
      setConfirmed(null);
      setQty(0);
      for (const key of [
        "reseller-review",
        "resellers",
        "reseller-dashboard",
        "reseller-finance-summary",
      ])
        void qc.invalidateQueries({ queryKey: [key] });
      setReason("");
      setErro("");
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      void qc.invalidateQueries({ queryKey: ["reseller-movements", resellerId] });
      onChanged();
    },
    onError: (e) => {
      setConfirmed(null);
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="font-semibold">Adicionar e retirar veículos</h4>
        <p className="text-sm text-muted-foreground">
          A calculadora soma as entradas e subtrai as saídas. Saldo na competência selecionada:{" "}
          <strong>{vehicles}</strong> {vehicles === 1 ? "veículo" : "veículos"}.
        </p>
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {lockedThrough ? (
        <p className="rounded-md bg-muted p-3 text-sm">
          Movimentações em modo de consulta. Há fatura até {lockedThrough}. Selecione uma
          competência posterior para lançar alterações.
        </p>
      ) : (
        <>
          <fieldset disabled={m.isPending} className="flex flex-wrap items-end gap-2">
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant={kind === "entrada" ? "default" : "outline"}
                onClick={() => {
                  setKind("entrada");
                  setConfirmed(null);
                }}
              >
                <ArrowUpRight className="mr-1 size-4" />
                Entrada
              </Button>
              <Button
                type="button"
                size="sm"
                variant={kind === "saida" ? "default" : "outline"}
                onClick={() => {
                  setKind("saida");
                  setConfirmed(null);
                }}
              >
                <ArrowDownRight className="mr-1 size-4" />
                Saída
              </Button>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mv-qty" className="text-xs">
                Quantidade
              </Label>
              <Input
                id="mv-qty"
                type="number"
                min={1}
                value={qty || ""}
                className="h-9 w-28"
                placeholder="ex.: 20"
                onChange={(e) => {
                  setConfirmed(null);
                  setQty(Number(e.target.value));
                }}
              />
            </div>
            <div className="min-w-40 flex-1 space-y-1">
              <Label htmlFor="mv-reason" className="text-xs">
                Motivo (opcional)
              </Label>
              <Input
                id="mv-reason"
                value={reason}
                maxLength={160}
                className="h-9"
                placeholder={kind === "entrada" ? "Novos clientes" : "Cancelamentos"}
                onChange={(e) => {
                  setConfirmed(null);
                  setReason(e.target.value);
                }}
              />
            </div>
          </fieldset>
          {qty !== 0 && !valid && (
            <p role="alert" className="text-sm text-destructive">
              {kind === "saida" && qty > vehicles
                ? "A saída excede o saldo disponível."
                : "Informe uma quantidade inteira entre 1 e 10.000."}
            </p>
          )}
          {valid && (
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted p-3 text-sm">
              <span>
                {competence} · {kind === "entrada" ? "Entrada" : "Saída"} de {qty} · Saldo{" "}
                <strong>
                  {vehicles} → {after}
                </strong>
              </span>
              {confirmed !== null && confirmed !== vehicles && (
                <span role="alert">Saldo alterado. Revise novamente.</span>
              )}
              {confirmed === vehicles ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={m.isPending}
                    onClick={() => setConfirmed(null)}
                  >
                    Voltar
                  </Button>
                  <Button
                    size="sm"
                    disabled={m.isPending}
                    onClick={() => {
                      setErro("");
                      m.mutate();
                    }}
                  >
                    {m.isPending
                      ? "Registrando…"
                      : kind === "entrada"
                        ? "Confirmar entrada"
                        : "Confirmar saída"}
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => setConfirmed(vehicles)}>
                  Revisar lançamento
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <h4 className="text-sm font-semibold">Histórico de {competence}</h4>
      {hist.isPending && <p>Consultando lançamentos…</p>}
      {hist.data?.length === 0 && <p className="text-sm">Nenhum lançamento nesta competência.</p>}
      {hist.data?.length === 100 && (
        <p className="text-xs">Exibindo os 100 lançamentos mais recentes.</p>
      )}
      {hist.isError && <p role="alert">Falha ao consultar as movimentações.</p>}
      {(hist.data?.filter((mv) => mv.competence === competence).length ?? 0) > 0 && (
        <div className="max-h-48 overflow-x-auto overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Registrado em</TableHead>
                <TableHead>Movimento</TableHead>
                <TableHead>Motivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(hist.data ?? [])
                .filter((mv) => mv.competence === competence)
                .map((mv) => (
                  <TableRow key={mv.id}>
                    <TableCell className="text-xs">{formatDateTimeBR(mv.created_at)}</TableCell>
                    <TableCell className="text-xs">
                      {mv.kind === "entrada" ? (
                        <span className="text-emerald-600">+{mv.quantity}</span>
                      ) : (
                        <span className="text-destructive">-{mv.quantity}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {mv.reason ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

function ChipsPanel({ resellerId, onChanged }: { resellerId: string; onChanged: () => void }) {
  const qc = useQueryClient();
  const listar = useServerFn(availableChipsFn);
  const linked = useServerFn(linkedResellerChipsFn);
  const owned = useQuery({
    queryKey: ["reseller-owned", resellerId],
    queryFn: () => linked({ data: { reseller: resellerId } }),
  });
  const [linkedSearch, filterLinked] = useState("");
  const [remove, setRemove] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [move, setMove] = useState("");
  const [target, setTarget] = useState("");
  const resetAction = () => {
    setMove("");
    setTarget("");
    setRemove(null);
  };
  const listPartners = useServerFn(resellersFn);
  const partners = useQuery({ queryKey: ["resellers"], queryFn: () => listPartners() });
  const current = partners.data?.rows.find((r) => r.id === resellerId);
  const destination = partners.data?.rows.find(
    (r) => r.id === target && r.active && r.id !== resellerId,
  );
  const visible =
    owned.data?.filter((c) => (!status || c.status === status) && matchesLine(c, linkedSearch)) ??
    [];
  const moveLine = useServerFn(transferLineFn);
  const transfer = useMutation({
    mutationFn: (data: {
      chip: string;
      source: string;
      target: string;
      rate: number;
      revision: number;
    }) => moveLine({ data }),
    onSuccess: () => {
      resetAction();
      setErro("");
      saveFeedback.success("Linha transferida.");
      atualizarIndicadoresDeChips(qc);
      onChanged();
    },
    onError: (e) => {
      setErro(e.message);
      saveFeedback.error(e);
      atualizarIndicadoresDeChips(qc);
    },
  });
  const vincular = useServerFn(setResellerChipsFn);
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [erro, setErro] = useState("");

  const q = useQuery({
    queryKey: ["chips-binding"],
    enabled: !!busca.trim(),
    queryFn: () => listar(),
  });

  const m = useMutation({
    mutationFn: (unlinkId: string | null) =>
      vincular({
        data: { reseller: resellerId, chips: unlinkId ? [unlinkId] : sel, vinculo: !unlinkId },
      }),
    onSuccess: () => {
      saveFeedback.success("Vínculos atualizados.");
      setRemove(null);
      atualizarIndicadoresDeChips(qc);
      setSel([]);
      setErro("");
      onChanged();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  const busy = m.isPending || transfer.isPending;
  const termo = busca.trim();
  const disponiveis = (q.data?.available ?? []).filter((c) => termo && matchesLine(c, termo));
  const ocupados = (q.data?.taken ?? []).filter((c) => termo && matchesLine(c, termo));
  const selected = (q.data?.available ?? []).filter(
    (c) => sel.includes(c.id) && ["ativo", "aguardando_ativacao"].includes(c.status),
  );
  const alternar = (id: string) =>
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="font-semibold">Chips do revendedor</h4>
        <p className="text-sm text-muted-foreground">
          Ao vincular uma linha nova bloqueada, o sistema registra a ativação hoje e inclui a
          mensalidade no próximo fechamento. Apenas chips livres podem ser vinculados.
        </p>
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <h4 className="font-semibold">Vinculados agora ({owned.data?.length ?? "…"})</h4>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-48 flex-1"
            aria-label="Filtrar linhas vinculadas"
            placeholder="Linha, ICCID, IMEI, placa ou veículo"
            value={linkedSearch}
            onChange={(e) => {
              filterLinked(e.target.value);
              resetAction();
            }}
          />
          <select
            className="rounded-md border bg-background p-2 text-sm"
            aria-label="Situação da linha"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              resetAction();
            }}
          >
            <option value="">Todas as situações</option>
            {Object.entries(lineStates).map(([k, label]) => (
              <option key={k} value={k}>
                {label} ({owned.data?.filter((c) => c.status === k).length ?? 0})
              </option>
            ))}
          </select>
        </div>
        {owned.isError ? (
          <Button variant="outline" onClick={() => owned.refetch()}>
            Falha na consulta · Tentar de novo
          </Button>
        ) : owned.isPending ? (
          "Carregando…"
        ) : !visible.length ? (
          "Nenhuma linha encontrada."
        ) : (
          <ul className="max-h-[28rem] overflow-auto divide-y">
            {visible.map((c) => {
              const pending =
                c.status === "em_cancelamento" || c.status === "reativacao_solicitada";
              const active = c.status === "ativo";
              const cancelled = c.status === "cancelado";
              return (
                <li key={c.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong>{c.msisdn ?? "Sem número"}</strong>
                        <span
                          className={
                            active
                              ? "rounded bg-primary/10 px-2 py-1 font-medium text-primary"
                              : pending
                                ? "rounded bg-amber-100 px-2 py-1 text-amber-950"
                                : "rounded bg-muted px-2 py-1"
                          }
                        >
                          {lineStates[c.status] ?? c.status}
                        </span>
                        <span className="text-xs">
                          {cancelled || c.status === "descartado"
                            ? "Sem mensalidade"
                            : current
                              ? "Repasse mensal " + formatBRL(current.chip_unit_cents)
                              : ""}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        ICCID <LineHistory line={c} /> {c.imei && " · IMEI " + c.imei}{" "}
                        {[c.vehicle_model, c.vehicle_plate].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {active && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            resetAction();
                            setMove(c.id);
                          }}
                        >
                          Transferir
                        </Button>
                      )}
                      {(active || c.status === "em_cancelamento") && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to="/cancelamentos" search={{ iccid: c.iccid }}>
                            {active ? "Cancelar" : "Acompanhar cancelamento"}
                          </Link>
                        </Button>
                      )}
                      {(cancelled || c.status === "reativacao_solicitada") && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to="/reativacao" search={{ iccid: c.iccid }}>
                            {cancelled ? "Reativar" : "Acompanhar reativação"}
                          </Link>
                        </Button>
                      )}
                      {!pending && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            resetAction();
                            setRemove(c.id);
                          }}
                        >
                          Desvincular
                        </Button>
                      )}
                    </div>
                  </div>
                  {remove === c.id && !pending && (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
                      Retirar do revendedor? A situação da linha será mantida.{" "}
                      {active && "A linha continuará ativa e poderá gerar custos."}
                      <Button size="sm" variant="outline" disabled={busy} onClick={resetAction}>
                        Voltar
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={async()=>{if(await decide("Desvincular a linha "+(c.msisdn||c.iccid)+"?","Confira o retorno ao estoque."))m.mutate(c.id)}}
                      >
                        Confirmar desvínculo
                      </Button>
                    </div>
                  )}
                  {move === c.id && active && (
                    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                      <p>
                        Transferir a linha ativa para outro revendedor. O novo repasse vale para os
                        próximos fechamentos.
                      </p>
                      <select
                        className="w-full rounded-md border bg-background p-2"
                        aria-label="Revendedor de destino"
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">Escolha o destino</option>
                        {partners.data?.rows
                          .filter((r) => r.active && r.id !== resellerId)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.trade_name || r.legal_name || r.name} ·{" "}
                              {formatBRL(r.chip_unit_cents)}/mês
                            </option>
                          ))}
                      </select>
                      {destination?.chip_unit_cents === 0 && (
                        <p role="alert" className="font-semibold text-destructive">
                          Destino com repasse zero. A linha ficará sem receita mensal.
                        </p>
                      )}
                      <Button size="sm" variant="outline" disabled={busy} onClick={resetAction}>
                        Voltar
                      </Button>
                      <Button
                        size="sm"
                        className="ml-2"
                        disabled={busy || !destination || partners.isError}
                        onClick={async () =>
                          destination && await decide("Transferir a linha "+(c.msisdn||c.iccid)+" para "+(destination.trade_name||destination.legal_name||destination.name)+"?","Confira o novo repasse antes de confirmar.") &&
                          transfer.mutate({
                            source: resellerId,
                            target: destination.id,
                            chip: c.id,
                            revision: c.revision,
                            rate: destination.chip_unit_cents,
                          })
                        }
                      >
                        Confirmar transferência
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Label htmlFor="chip-busca" className="text-xs">
          Buscar chip livre
        </Label>
        <Input
          id="chip-busca"
          value={busca}
          maxLength={40}
          placeholder="ICCID ou linha"
          onChange={(e) => setBusca(e.target.value)}
          className="h-9"
        />
        <div className="max-h-40 overflow-y-auto rounded-md border p-2">
          {disponiveis.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {!termo
                ? "Digite a linha ou o ICCID para buscar."
                : q.isPending
                  ? "Buscando…"
                  : "Nenhum chip livre para vincular."}
            </p>
          ) : (
            <ul className="space-y-1">
              {disponiveis.slice(0, 100).map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={busy || !["ativo", "aguardando_ativacao"].includes(c.status)}
                    checked={sel.includes(c.id)}
                    onChange={() => alternar(c.id)}
                    aria-label={`Selecionar ${c.iccid}`}
                  />
                  <span className="font-mono text-xs">
                    <LineHistory line={c} />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {c.msisdn ?? "sem linha"} · {lineStates[c.status] ?? c.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Ocupados que casam com a busca: aparecem, mas bloqueados e identificados. */}
        {ocupados.length > 0 && (
          <div className="rounded-md border border-dashed p-2">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Indisponíveis (já vinculados)
            </p>
            <ul className="space-y-1">
              {ocupados.slice(0, 50).map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
                >
                  <span className="font-mono text-xs line-through">
                    <LineHistory line={c} />
                  </span>
                  <span className="text-xs">{holderDescription(c)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(partners.isError || (q.isError && termo)) && (
          <p role="alert">Falha ao consultar vínculos ou preços. Atualize a página.</p>
        )}
        {sel.length > 0 && (
          <div className="rounded-md border p-3 text-sm">
            {selected.map((c) => c.msisdn || c.iccid).join(", ")}
            <p>
              {selected.filter((c) => c.status === "aguardando_ativacao").length} linhas novas serão
              ativadas hoje.
            </p>
            {current && (
              <p>
                Repasse mensal das selecionadas ·{" "}
                {formatBRL(current.chip_unit_cents * selected.length)}
              </p>
            )}
            {current?.chip_unit_cents === 0 && (
              <p role="alert" className="font-semibold text-destructive">
                Repasse zero. As linhas ficarão sem receita mensal.
              </p>
            )}
            {selected.length !== sel.length && (
              <p>Seleção desatualizada. Limpe e selecione novamente.</p>
            )}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setSel([])}>
              Limpar seleção
            </Button>
          </div>
        )}
        <Button
          size="sm"
          disabled={
            busy ||
            !current?.active ||
            partners.isError ||
            q.isError ||
            !sel.length ||
            selected.length !== sel.length
          }
          onClick={async () => {
            setErro("");
            if(!await decide("Vincular ao revendedor "+(current?.trade_name||current?.legal_name||current?.name)+"?",selected.map(c=>c.msisdn||c.iccid).join(", ")))return;
            m.mutate(null);
          }}
        >
          {m.isPending ? "Atualizando…" : `Vincular ${sel.length || ""}`.trim()}
        </Button>
      </div>
    </section>
  );
}

/**
 * Módulos e serviços adicionais deste revendedor.
 *
 * O catálogo vem de Configurações › Preços (`service_catalog`), que é onde o
 * dono cria, edita e desativa o que a CarBlock cobra. Antes esta tela usava uma
 * lista fixa no código: o que ele criava no catálogo não aparecia aqui, e o que
 * ele apagava continuava sendo cobrado.
 *
 * Cada revendedor pode ter valor diferente do padrão do catálogo (contrato
 * antigo paga menos), por isso o valor é editável por linha.
 */
function ServicesPanel({
  resellerId,
  onChanged,
}: {
  resellerId: string;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const carregar = useServerFn(resellerChargesFn);
  const salvar = useServerFn(saveResellerChargesFn);
  const catalogoFn = useServerFn(listServiceCatalogFn);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(true);

  const q = useQuery({
    queryKey: ["reseller-charges", resellerId],
    queryFn: () => carregar({ data: { reseller: resellerId } }),
  });
  const cat = useQuery({ queryKey: ["service-catalog"], queryFn: () => catalogoFn({}) });

  const [estado, setEstado] = useState<Record<string, { qty: number; unit: number }>>({});

  const atuais = new Map((q.data ?? []).map((c) => [c.key, c]));

  // o catálogo ativo, mais o que este revendedor já contratou mesmo que tenha
  // sido desativado depois (senão o valor sumiria da cobrança sem aviso)
  const itens = useMemo(() => {
    const ativos = (cat.data ?? [])
      .filter((i) => i.active)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((i) => ({
        key: i.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
        label: i.name,
        kind: i.category === "modulo" ? ("modulo" as const) : ("servico" as const),
        defaultCents: i.default_cents,
      }));
    for (const c of atuais.values()) {
      if (c.quantity > 0 && !ativos.some((a) => a.key === c.key)) {
        ativos.push({
          key: c.key,
          label: c.label,
          kind: c.kind === "modulo" ? "modulo" : "servico",
          defaultCents: c.unit_cents,
        });
      }
    }
    return ativos;
  }, [cat.data, q.data]);

  const base = (key: string, padrao: number) => {
    const atual = atuais.get(key);
    return {
      qty: estado[key]?.qty ?? (atual?.active ? atual.quantity : 0),
      unit: estado[key]?.unit ?? (atual?.unit_cents ?? padrao),
    };
  };

  const m = useMutation({
    mutationFn: () =>
      salvar({
        data: {
          reseller: resellerId,
          items: itens.map((item) => {
            const b = base(item.key, item.defaultCents);
            return { key: item.key, label: item.label, kind: item.kind, quantity: b.qty, unit_cents: b.unit };
          }),
        },
      }),
    onSuccess: () => {
      saveFeedback.success("Serviços recorrentes salvos.");
      setEstado({});
      for(const key of ["reseller-review","reseller-finance-summary","reseller-dashboard"])
        void qc.invalidateQueries({queryKey:[key]});
      setErro("");
      void qc.invalidateQueries({ queryKey: ["reseller-charges", resellerId] });
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      onChanged();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  const total = itens.reduce((soma, item) => {
    const b = base(item.key, item.defaultCents);
    return soma + b.qty * b.unit;
  }, 0);

  const contratados = itens.filter((i) => base(i.key, i.defaultCents).qty > 0).length;

  return (
    <section className="space-y-3 rounded-md border p-4">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        onClick={() => setAberto((v) => !v)}
      >
        <div>
          <h4 className="font-semibold">Serviços recorrentes do contrato</h4>
          <p className="text-sm text-muted-foreground">
            {contratados > 0
              ? `${contratados} contratado${contratados > 1 ? "s" : ""} · ${formatBRL(total)}/mês`
              : "Nada contratado. Valor fixo mensal, não escala com veículos."}
          </p>
        </div>
        <ChevronDown className={`size-4 transition ${aberto ? "rotate-180" : ""}`} />
      </button>

      {aberto && (
        <div className="space-y-3">
          {erro && (
            <Alert variant="destructive">
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}

          <p className="text-sm text-muted-foreground">Alterações afetam as contagens em aberto. Faturas emitidas permanecem iguais. Para retirar um serviço, informe quantidade zero.</p>
          {cat.isError || q.isError ? <p role="alert">Não foi possível carregar os serviços. Reabra a aba antes de editar.</p> : cat.isPending || q.isPending ? (
            <p className="text-sm text-muted-foreground">
              <Loader2 className="mr-1 inline size-3 animate-spin" /> Carregando o catálogo…
            </p>
          ) : itens.length === 0 ? (
            <Alert>
              <AlertDescription>
                Nenhum serviço no catálogo. Cadastre em <strong>Configurações › Preços › Serviços e módulos</strong>.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Serviço</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Qtd</TableHead>
                      <TableHead>Valor (R$)</TableHead>
                      <TableHead>Subtotal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {itens.map((item) => {
                      const b = base(item.key, item.defaultCents);
                      return (
                        <TableRow key={item.key}>
                          <TableCell className="text-sm">{item.label}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {item.kind === "modulo" ? "módulo" : "serviço"}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={0}
                              max={999}
                              value={b.qty || ""}
                              className="h-8 w-20"
                              aria-label={`Quantidade de ${item.label}`}
                              onChange={(e) =>
                                setEstado((s) => ({
                                  ...s,
                                  [item.key]: {
                                    qty: Math.max(0, Math.trunc(Number(e.target.value))),
                                    unit: b.unit,
                                  },
                                }))
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={b.unit / 100}
                              className="h-8 w-24"
                              aria-label={`Valor de ${item.label}`}
                              onChange={(e) =>
                                setEstado((s) => ({
                                  ...s,
                                  [item.key]: {
                                    qty: b.qty,
                                    unit: Math.max(0, Math.round(Number(e.target.value) * 100)),
                                  },
                                }))
                              }
                            />
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {formatBRL(b.qty * b.unit)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3">
                <span className="text-sm">
                  Total de serviços e módulos: <strong>{formatBRL(total)}/mês</strong>
                </span>
                <Button size="sm" disabled={m.isPending} onClick={() => m.mutate()}>
                  <Save className="mr-1 size-4" />
                  {m.isPending ? "Salvando…" : "Salvar serviços"}
                </Button>
              </div>

              <p className="text-xs text-muted-foreground">
                Quantidade zero significa que o serviço não é cobrado. O valor pode ser diferente
                do catálogo por contrato. Este sistema só soma — não emite nota fiscal nem faz
                gestão financeira.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function LatePanel({ detail }: { detail: ResellerDetail }) {
  const [valor, setValor] = useState(0);
  const [dias, setDias] = useState(0);

  const r = computeLateCharges(
    Math.round(valor * 100),
    dias,
    detail.fine_percent,
    detail.interest_percent_month,
  );

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="flex items-center gap-2 font-semibold">
          <TrendingUp className="size-4" />
          Simular atraso (inadimplência)
        </h4>
        <p className="text-sm text-muted-foreground">
          Usa a multa de {detail.fine_percent}% e os juros de{" "}
          {detail.interest_percent_month}% ao mês deste revendedor.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="late-valor" className="text-xs">
            Valor em atraso (R$)
          </Label>
          <Input
            id="late-valor"
            type="number"
            min={0}
            step="0.01"
            value={valor || ""}
            onChange={(e) => setValor(Math.max(0, Number(e.target.value)))}
            className="h-9"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="late-dias" className="text-xs">
            Dias de atraso
          </Label>
          <Input
            id="late-dias"
            type="number"
            min={0}
            value={dias || ""}
            onChange={(e) => setDias(Math.max(0, Math.trunc(Number(e.target.value))))}
            className="h-9"
          />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Total com encargos</p>
          <p className="text-lg font-bold">{formatBRL(r.total_cents)}</p>
        </div>
      </div>
      {dias > 0 && (
        <div className="rounded-md bg-muted p-3 text-sm">
          <div className="flex justify-between">
            <span>Valor original</span>
            <span>{formatBRL(r.amount_cents)}</span>
          </div>
          <div className="flex justify-between">
            <span>Multa ({detail.fine_percent}%)</span>
            <span>{formatBRL(r.fine_cents)}</span>
          </div>
          <div className="flex justify-between">
            <span>Juros ({dias} dias)</span>
            <span>{formatBRL(r.interest_cents)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
            <span>Total</span>
            <span>{formatBRL(r.total_cents)}</span>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Fecha a contagem do mês deste revendedor.
 *
 * O valor não é digitado nem somado à mão: o banco conta os chips ativos do
 * cadastro, soma as faixas dos veículos, os serviços e os cancelamentos do mês,
 * e grava esse retrato. Depois do fechamento, mudar o cadastro não altera o
 * que já foi cobrado.
 */
function FecharContagem({
  resellerId,
  competence,
  onDone,
}: {
  resellerId: string;
  competence: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const fechar = useServerFn(fecharContagemFn);
  const [aberto, setAberto] = useState(false);
  const faturas = useMonthInvoices(competence);
  const reviewMonth = useServerFn(monthReviewFn);
  const review = useQuery({
    queryKey:["reseller-review",resellerId,competence],
    queryFn:()=>reviewMonth({data:{reseller:resellerId,competence}}),
    refetchInterval:30000,
  });
  const unavailable = !review.isSuccess || review.data.source==="invoice" || review.data.total!==review.data.report || review.isFetching;
  const [confirmedTotal,setConfirmedTotal]=useState<number>();
  const faturamento = faturas.data?.find(i => i.reseller_id === resellerId);

  const m = useMutation({
    mutationFn: async () => {
      const fresh = await review.refetch();
      if (!fresh.isSuccess || fresh.data.source === "invoice" ||
          fresh.data.total !== confirmedTotal || fresh.data.report !== fresh.data.total) {
        throw new Error("Não foi possível confirmar o valor. Confira o fechamento novamente.");
      }
      return fechar({ data: { resellerId, competence } });
    },
    onSuccess: (r) => {
      toast.success(r.invoice_created
        ? `Cobrança de ${competence} registrada: ${formatBRL(r.total_cents)} em aberto.`
        : `A cobrança de ${competence} já estava registrada (${formatBRL(r.total_cents)}). Nenhuma duplicação.`);
      for (const key of ["reseller-review","reseller-detail","reseller-invoices","reseller-finance-summary",
        "reseller-dashboard","invoice-list","reseller-lines","resellers"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
      setAberto(false);
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
    {review.isSuccess ? <ResellerReview data={review.data}/> : review.isPending ? <p>Conferindo movimentos…</p> : <Button variant="outline" onClick={()=>review.refetch()}>Falha ao conferir movimentos · Tentar novamente</Button>}
    <section className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-semibold">Fechamento e cobrança interna — {competence}</h4>
          <p className="text-sm text-muted-foreground">
            Confirme a contagem para registrar uma única cobrança interna referente ao mês.
            O sistema usa o valor da contagem já salva, quando existir, e não envia boleto,
            Pix, WhatsApp ou e-mail ao revendedor.
          </p>
        </div>
        {!aberto && !faturamento && (
          <Button size="sm" onClick={() => {setConfirmedTotal(review.data?.total);setAberto(true)}} disabled={unavailable || !faturas.isSuccess}>
            <ClipboardCheck className="mr-1 size-4" />
            Fechar contagem e gerar cobrança
          </Button>
        )}
      </div>
      {faturas.isError && <Alert variant="destructive"><AlertDescription>
        Não foi possível verificar faturas anteriores. A geração ficou bloqueada para evitar duplicidade.
        <Button size="sm" variant="outline" className="ml-2" onClick={() => void faturas.refetch()}>
          Tentar novamente
        </Button>
      </AlertDescription></Alert>}
      {faturamento && <div className="rounded-md border p-3 text-sm">
        <p className="font-semibold">Cobrança de {competence} já registrada.</p>
        <p>Valor gerado: <strong>{formatBRL(faturamento.total_cents)}</strong></p>
        <p>Status: <strong>{faturamento.status === "paga" ? "Paga" : faturamento.status === "aberta" ? "Em aberto" : "Cancelada"}</strong></p>
        <p className="text-xs text-muted-foreground">
          Para registrar o recebimento, use “Marcar como paga” em Histórico e pagamentos.
          Essa cobrança não será gerada novamente.
        </p>
      </div>}
      {aberto && review.data && confirmedTotal!==review.data.total && <p role="alert">O valor mudou. Volte e confira o novo total.</p>}
      {aberto && !faturamento && (
        <div className="space-y-3 rounded-md bg-muted p-3">
          <p className="text-sm">
            Confirme a competência <strong>{competence}</strong> no valor de <strong>{formatBRL(confirmedTotal??0)}</strong>. Se existir uma contagem gravada
            anteriormente, o valor dela será preservado. O fechamento e a cobrança serão
            registrados juntos com status <strong>Em aberto</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => m.mutate()} disabled={unavailable || review.data?.total!==confirmedTotal || m.isPending || !faturas.isSuccess}>
              {m.isPending ? "Registrando…" : "Confirmar e gravar cobrança"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAberto(false)} disabled={m.isPending}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </section></>
  );
}
