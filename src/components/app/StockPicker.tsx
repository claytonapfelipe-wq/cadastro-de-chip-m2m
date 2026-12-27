import { Link } from "@tanstack/react-router";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { availableStockFn } from "@/lib/api/customers.functions";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { CHIP_LABELS, todayBR, formatLocalDate, ALERT_DAYS } from "@/lib/chip-rules";
import { formatMoney } from "@/lib/money";
import type { StockPair } from "@/lib/stock-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { StockAssignment } from "./CustomerDialogs";
import type { AssignmentChip } from "./CustomerLines";

export function StockPicker({ par }: { par: StockPair }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"ativo" | "aguardando_ativacao" | "urgente" | undefined>();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [chip, setChip] = useState<AssignmentChip | null>(null);
  const qc = useQueryClient();
  const get = useServerFn(availableStockFn);
  const data = {
    supplier: par.supplier_id,
    carrier: par.carrier_id,
    q,
    page,
    ...(status ? { status } : {}),
  };
  const lines = useQuery({
    queryKey: ["available-stock", data],
    queryFn: () => get({ data }),
    enabled: open,
  });
  const total = lines.data?.total;
  useEffect(() => {
    if (page && total !== undefined && page * 10 >= total)
      setPage(Math.max(0, Math.ceil(total / 10) - 1));
  }, [page, total]);
  const today = open ? todayBR() : "";
  return (
    <>
      <Button
        size="sm"
        disabled={!par.estoque}
        onClick={() => {
          setStatus(undefined);
          setQ("");
          setPage(0);
          setOpen(true);
        }}
      >
        Vincular chip
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Escolher chip disponível</DialogTitle>
              <DialogDescription>
                {par.supplier_name} · {par.carrier_name}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap gap-2">
              {([undefined, "ativo", "aguardando_ativacao", "urgente"] as const).map((value) => (
                <Button
                  key={value ?? "all"}
                  size="sm"
                  aria-pressed={status === value}
                  variant={status === value ? "default" : "outline"}
                  onClick={() => {
                    setStatus(value);
                    setPage(0);
                  }}
                >
                  {value === "ativo"
                    ? "Ativas livres"
                    : value === "urgente"
                      ? "Prazos urgentes"
                      : value
                        ? "Aguardando ativação"
                        : "Todas"}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {status === "ativo"
                ? "Reutilize primeiro as linhas de maior custo cadastrado."
                : status === "urgente"
                  ? `Vencidos ou com vencimento nos próximos ${ALERT_DAYS} dias, incluindo hoje.`
                  : status
                    ? "Confirme a ativação com a operadora."
                    : "Confira as linhas ativas livres antes de comprar novos chips."}
            </p>
            <Input
              aria-label="Buscar no estoque"
              inputMode="numeric"
              placeholder="Número, ICCID ou IMEI"
              value={q}
              onChange={(e) => {
                setPage(0);
                setQ(e.target.value.replace(/\D/g, "").slice(0, 32));
              }}
            />
            {lines.isPending && <p>Buscando…</p>}
            {lines.error && <p role="alert">{lines.error.message}</p>}
            {lines.data?.rows.length === 0 && <p>Nenhuma linha disponível nesta página.</p>}
            {lines.data?.rows.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm"
              >
                <div>
                  <strong>{l.msisdn ?? "Sem número"}</strong> · {CHIP_LABELS[l.status]}
                  <p className="text-xs text-muted-foreground">
                    ICCID {l.iccid} ·{" "}
                    {l.sale_cents ? formatMoney(l.sale_cents) + "/mês" : "Sem mensalidade"}
                  </p>
                  <p>
                    {l.cost_cents == null
                      ? "Custo pendente"
                      : "Custo cadastrado " + formatMoney(l.cost_cents)}
                  </p>
                  {l.status === "aguardando_ativacao" && (
                    <ActivationDue
                      date={l.activation_deadline_override ?? l.activation_deadline}
                      today={today}
                    />
                  )}
                  <Link
                    to="/cancelamentos"
                    search={{ iccid: l.iccid }}
                    className="text-xs text-primary underline"
                  >
                    Solicitar cancelamento
                  </Link>
                </div>
                <Button size="sm" variant="outline" onClick={() => setChip(l)}>
                  Selecionar
                </Button>
              </div>
            ))}
            <div className="flex justify-between">
              <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
                Anterior
              </Button>
              <Button
                variant="outline"
                disabled={(page + 1) * 10 >= (lines.data?.total ?? 0)}
                onClick={() => setPage(page + 1)}
              >
                Próxima
              </Button>
            </div>
            {chip && (
              <StockAssignment
                chip={chip}
                onClose={() => setChip(null)}
                onSaved={() => atualizarIndicadoresDeChips(qc)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function ActivationDue({ date, today }: { date: string | null; today: string }) {
  if (!date) return <p>Prazo de ativação pendente</p>;
  const days = differenceInCalendarDays(parseISO(date), parseISO(today));
  return (
    <p className={days <= ALERT_DAYS ? "font-medium text-destructive" : ""}>
      {days < 0
        ? "Prazo vencido"
        : days === 0
          ? "Vence hoje"
          : days === 1
            ? "Vence amanhã"
            : "Ativar em até " + days + " dias"}{" "}
      · {formatLocalDate(date)}
    </p>
  );
}
