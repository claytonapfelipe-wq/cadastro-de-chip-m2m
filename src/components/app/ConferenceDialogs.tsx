import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { conferenceCheckFn, conferenceHistoryFn } from "@/lib/api/conferences.functions";
import { conferenceSchema } from "@/lib/conference-rules";
import { todayBR } from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { OperationalTimeline } from "./OperationalTimeline";
/**
 * O que o diálogo de conferência precisa de um chip.
 *
 * Assim ele serve tanto para a página de Conferências (ConferenceRow) quanto
 * para a aba de Cancelamentos, que tem a linha em cancelamento e não carrega
 * todos os campos do chip (19/12/2026, pedido do dono: conferir sem trocar de
 * aba).
 */
export type ConferivelChip = {
  id: string;
  iccid: string;
  revision: number;
  msisdn?: string | null;
  carrier_name?: string | null;
  purchase_date?: string | null;
  /** Prazo mostrado no diálogo (o da conferência). */
  deadline?: string | null;
};

export function ConferenceDialog({
  fromBell = false,
  chip,
  onClose,
  onSaved,
}: {
  fromBell?: boolean;
  chip: ConferivelChip;
  onClose: () => void;
  onSaved: (result: string) => void;
}) {
  const check = useServerFn(conferenceCheckFn);
  const [result, setResult] = useState<"cancelado" | "nao_cancelado" | "reativar" | null>(null),
    [date, setDate] = useState(todayBR()),
    [notes, setNotes] = useState(""),
    [error, setError] = useState("");
  const m = useMutation({
    mutationFn: () =>
      check({
        data: {
          chip: chip.id,
          revision: chip.revision,
          result: result!,
          ...(result === "reativar" ? { activation: date } : {}),
          notes,
          confirm: true,
        },
      }),
    onSuccess: () => {
      onSaved(result!);
      onClose();
    },
    onError: (e) => setError(e.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>A linha já foi cancelada?</DialogTitle>
          <DialogDescription>
            {[chip.msisdn, chip.carrier_name, "ICCID " + chip.iccid].filter(Boolean).join(" · ")}
          </DialogDescription>
        </DialogHeader>
        {chip.deadline && (
          <div className="text-sm">Prazo: {formatDateTimeBR(chip.deadline)}</div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <fieldset disabled={m.isPending} className="grid gap-2">
          <Button aria-pressed={result === "cancelado"} variant={result === "cancelado" ? "default" : "outline"} onClick={() => setResult("cancelado")}>Linha cancelada</Button>
          <Button aria-pressed={result === "nao_cancelado"} variant={result === "nao_cancelado" ? "default" : "outline"} onClick={() => setResult("nao_cancelado")}>Reenviar para cancelamento</Button>
          {!fromBell && <Button variant={result === "reativar" ? "default" : "outline"} onClick={() => setResult("reativar")}>Reativação confirmada pela operadora</Button>}
        </fieldset>
        {result === "nao_cancelado" && <p className="text-sm">Reenvie o pedido à operadora antes de confirmar. O sistema apenas registra o reenvio, retira o alerta e agenda a conferência para daqui a 72 horas úteis.</p>}
        {result === "cancelado" && <p className="text-sm">Confirme somente se a operadora já cancelou a linha. A conferência será encerrada para toda a equipe.</p>}
        {result === "reativar" && (
          <>
            <Label htmlFor="conference-date">Data efetiva de ativação</Label>
            <Input
              id="conference-date"
              type="date"
              min={chip.purchase_date ?? undefined}
              max={todayBR()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </>
        )}
        <Label htmlFor="conference-notes">Observações</Label>
        <Textarea
          id="conference-notes"
          value={notes}
          maxLength={2000}
          onChange={(e) => setNotes(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button
            disabled={!result || m.isPending}
            onClick={() => {
              const d = conferenceSchema.safeParse({
                chip: chip.id,
                revision: chip.revision,
                result,
                ...(result === "reativar" ? { activation: date } : {}),
                notes,
                confirm: true,
              });
              if (!d.success) {
                setError(d.error.issues[0]?.message ?? "Dados inválidos");
                return;
              }
              m.mutate();
            }}
          >
            {result === "nao_cancelado" ? "Confirmar reenvio" : result === "cancelado" ? "Confirmar cancelamento" : "Confirmar resultado"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function ConferenceHistory({ chip, onClose }: { chip: ConferivelChip; onClose: () => void }) {
  const fn = useServerFn(conferenceHistoryFn);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["conference-history", chip.id, page],
    queryFn: () => fn({ data: { id: chip.id, page } }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Histórico de conferências</DialogTitle>
          <DialogDescription>ICCID {chip.iccid} · Horário de Brasília</DialogDescription>
        </DialogHeader>
        {q.isPending && <p>Carregando…</p>}
        {q.error && (
          <Alert variant="destructive">
            <AlertDescription>{q.error.message}</AlertDescription>
          </Alert>
        )}
        {q.data?.entries.map((e) => (
          <div key={e.id} className="mb-2 text-xs text-muted-foreground">
            Prazo utilizado: {formatDateTimeBR(e.deadline)} · Revisão do calendário:{" "}
            {e.calendar_revision}
            {e.notes && <p>{e.notes}</p>}
          </div>
        ))}
        <OperationalTimeline entries={q.data?.entries ?? []} />
        {q.data?.total === 0 && <p>Nenhuma conferência registrada.</p>}
        <div className="flex justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={!page}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span>{page + 1}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!q.data || (page + 1) * 25 >= q.data.total}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
