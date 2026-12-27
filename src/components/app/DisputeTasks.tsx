import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { disputeHistoryFn } from "@/lib/api/disputes.functions";
import { formatLocalDate, todayBR } from "@/lib/chip-rules";
import { deadlineLabel } from "@/lib/dispute-report";
import { Button } from "@/components/ui/button";
import { DisputeDialog } from "./Disputes";

export function DisputeTasks() {
  const load = useServerFn(disputeHistoryFn);
  const history = useQuery({
    queryKey: ["invoice-history"],
    queryFn: () => load(),
    refetchInterval: 300000,
  });
  const [focus, setFocus] = useState<{ id: string; current: import("@/lib/disputes").Snapshot }>();
  const [expanded, setExpanded] = useState(false);
  const [mine, setMine] = useState(false);
  const open = history.data?.cases.filter((c) => !c.current.closed) ?? [];
  const pending = mine ? open.filter((c) => c.current.owner?.id === history.data?.viewer) : open;
  const today = todayBR();
  if (history.isError)
    return (
      <Button variant="outline" onClick={() => void history.refetch()}>
        Recarregar prazos de contestações
      </Button>
    );
  if (!open.length && !focus) return null;
  return (
    <section className="rounded-xl border bg-card p-4" aria-label="Contestações pendentes">
      <h2 className="font-semibold">Acompanhar contestações ({pending.length})</h2>
      <p className="text-xs text-muted-foreground">
        Agenda compartilhada entre administradores. Os prazos acompanham a última tratativa.
      </p>
      <label className="text-sm">
        <input
          type="checkbox"
          checked={mine}
          onChange={(e) => {
            setMine(e.target.checked);
            setExpanded(false);
          }}
        />{" "}
        Minhas contestações
      </label>
      {!pending.length && <p>Nenhuma contestação sob sua responsabilidade.</p>}
      {pending.slice(0, expanded ? pending.length : 5).map(({ id, current: d }) => (
        <div
          key={id}
          className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"
        >
          <div className="min-w-0 break-words">
            <strong className={d.due < today ? "text-destructive" : ""}>
              {deadlineLabel(d.due, today)} · {formatLocalDate(d.due)}
            </strong>
            <p>
              {d.reference} · {d.month} · Responsável {d.owner?.name ?? "sem atribuição"} · Última
              tratativa por {d.actor}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setFocus({ id, current: d })}>
            Registrar tratativa
          </Button>
        </div>
      ))}
      {pending.length > 5 && (
        <Button variant="link" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Mostrar menos" : "Ver todas"}
        </Button>
      )}
      {focus && <DisputeDialog focus={focus} onClose={() => setFocus(undefined)} />}
    </section>
  );
}
