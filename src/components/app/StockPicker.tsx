import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { availableStockFn } from "@/lib/api/customers.functions";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { CHIP_LABELS } from "@/lib/chip-rules";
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
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [chip, setChip] = useState<AssignmentChip | null>(null);
  const qc = useQueryClient();
  const get = useServerFn(availableStockFn);
  const data = { supplier: par.supplier_id, carrier: par.carrier_id, q, page };
  const lines = useQuery({
    queryKey: ["available-stock", data],
    queryFn: () => get({ data }),
    enabled: open,
  });
  return (
    <>
      <Button
        size="sm"
        disabled={!par.estoque}
        onClick={() => {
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
