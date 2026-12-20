import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { useServerFn } from "@tanstack/react-start";
import { RotateCcw, AlertTriangle, Loader2 } from "lucide-react";
import {
  resendCancellationFn,
  listCancellationAttemptsFn,
} from "@/lib/api/cancellation-attempts.functions";
import {
  attemptResultLabel,
  attemptIsOverdue,
  pendingAttempt,
  failedAttemptCount,
  needsEscalation,
  ESCALATION_AFTER_ATTEMPTS,
  type CancellationAttempt,
} from "@/lib/cancellation-attempts";
import { resendCancellationSchema } from "@/lib/cancellation-attempts";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

/** Lista o histórico de tentativas e permite reenviar quando o prazo venceu. */
export function CancellationAttemptsPanel({
  chipId,
  revision,
  onChanged,
}: {
  chipId: string;
  revision: number;
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listCancellationAttemptsFn);
  const resend = useServerFn(resendCancellationFn);
  const q = useQuery({
    queryKey: ["cancellation-attempts", chipId],
    queryFn: () => list({ data: { chip: chipId } }),
  });
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const m = useMutation({
    mutationFn: () => resend({ data: { chip: chipId, revision, notes } }),
    onSuccess: () => {
      setOpen(false);
      setNotes("");
      void q.refetch();
      atualizarIndicadoresDeChips(qc);
      onChanged?.();
    },
    onError: (e) => setError(e.message),
  });

  const attempts: CancellationAttempt[] = q.data ?? [];
  const pendente = pendingAttempt(attempts);
  const podeReenviar = !!pendente && attemptIsOverdue(pendente);
  const falhas = failedAttemptCount(attempts);

  if (q.isPending) {
    return (
      <p className="text-sm text-muted-foreground">
        <Loader2 className="mr-1 inline size-3 animate-spin" />
        Carregando tentativas…
      </p>
    );
  }
  if (q.error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{q.error.message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Tentativas de cancelamento</h3>
        <div className="flex items-center gap-2">
          {attempts.length > 0 && (
            <Badge variant="outline">
              {attempts.length === 1 ? "1 tentativa" : `${attempts.length} tentativas`}
            </Badge>
          )}
          {needsEscalation(attempts) && (
            <Badge variant="destructive">
              <AlertTriangle className="mr-1 size-3" />
              Escalar ({falhas} sem sucesso)
            </Badge>
          )}
        </div>
      </div>

      {attempts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma tentativa registrada para este chip.
        </p>
      ) : (
        <ul className="space-y-2">
          {attempts.map((a) => {
            const overdue = attemptIsOverdue(a);
            return (
              <li
                key={a.attempt_number}
                className="rounded-md border p-3 text-sm"
                data-testid={`attempt-${a.attempt_number}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    Tentativa {a.attempt_number} · {attemptResultLabel[a.result]}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Enviada {formatDateTimeBR(a.sent_at)}
                  </span>
                </div>
                <div className="mt-1 text-muted-foreground">
                  Prazo: {formatDateTimeBR(a.deadline)}
                  {a.result === "pendente" &&
                    (overdue ? (
                      <span className="ml-2 font-medium text-destructive">
                        vencido — pode reenviar
                      </span>
                    ) : (
                      <span className="ml-2">
                        {a.hours_left > 0
                          ? `faltam ${a.hours_left}h úteis`
                          : "no limite do prazo"}
                      </span>
                    ))}
                </div>
                {a.resolved_at && (
                  <div className="mt-1 text-xs text-muted-foreground">
                    Encerrada {formatDateTimeBR(a.resolved_at)}
                    {a.resolved_by_name ? ` por ${a.resolved_by_name}` : ""}
                  </div>
                )}
                {a.notes && <p className="mt-1 whitespace-pre-line">{a.notes}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {podeReenviar && (
        <Button size="sm" onClick={() => setOpen(true)} data-testid="resend-button">
          <RotateCcw className="mr-1 size-4" />
          Reenviar cancelamento
        </Button>
      )}
      {pendente && !podeReenviar && (
        <p className="text-sm text-muted-foreground">
          O reenvio fica liberado quando o prazo de 72 horas úteis vencer.
        </p>
      )}
      {falhas >= 1 && !pendente && (
        <p className="text-sm text-muted-foreground">
          Última tentativa encerrada sem cancelamento. Registre uma nova conferência para
          reenviar.
        </p>
      )}
      {needsEscalation(attempts) && (
        <Alert>
          <AlertDescription>
            Já são {falhas} tentativas sem sucesso. A partir de {ESCALATION_AFTER_ATTEMPTS},
            vale acionar o fornecedor ou avaliar o descarte do chip.
          </AlertDescription>
        </Alert>
      )}

      <Dialog open={open} onOpenChange={(o) => !m.isPending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reenviar cancelamento</DialogTitle>
            <DialogDescription>
              A tentativa {pendente?.attempt_number} será encerrada como não cancelada e uma
              nova contagem de 72 horas úteis começa agora.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Label htmlFor="resend-notes">Observação (opcional)</Label>
          <Textarea
            id="resend-notes"
            value={notes}
            maxLength={2000}
            placeholder="Ex.: operadora informou que o pedido não foi processado."
            onChange={(e) => setNotes(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={m.isPending}>
              Voltar
            </Button>
            <Button
              disabled={m.isPending}
              onClick={() => {
                const d = resendCancellationSchema.safeParse({ chip: chipId, revision, notes });
                if (!d.success) {
                  setError(d.error.issues[0]?.message ?? "Dados inválidos");
                  return;
                }
                setError("");
                m.mutate();
              }}
            >
              {m.isPending ? "Reenviando…" : "Confirmar reenvio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
