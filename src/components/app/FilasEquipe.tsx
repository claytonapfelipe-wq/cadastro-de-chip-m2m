import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { myTasksFn } from "@/lib/api/tasks.functions";
import { todayBR, formatLocalDate } from "@/lib/chip-rules";
import { gargalos, filtroEquipe, metricas, type Recorte } from "@/lib/produtividade";
import { Button } from "@/components/ui/button";
import { AtribuirTarefa } from "./AtribuirTarefa";
type Task = Awaited<ReturnType<typeof myTasksFn>>["rows"][number];
const labels: Record<string, string> = {
  conferir_cancelamento: "Cancelamento",
  conferir_ativacao: "Ativação",
  conferir_reativacao: "Reativação",
  estoque_baixo: "Estoque",
  agenda_vencida: "Agenda vencida",
  agenda_hoje: "Agenda de hoje",
  manual: "Tarefas manuais",
};
export function FilasEquipe({
  rows,
  recorte,
  limpar,
}: {
  rows: Task[];
  recorte: Recorte | null;
  limpar: () => void;
}) {
  const today = todayBR();
  const qc = useQueryClient();
  const [task, setTask] = useState<Task | null>(null);
  const [kind, setKind] = useState("");
  const [limit, setLimit] = useState(8);
  const groups = gargalos(rows, today);
  const active = groups.find((g) => g.kind === kind);
  const selection = recorte ?? { id: "total", nome: "Equipe", metrica: "atrasadas", dias: 7 };
  const filter = filtroEquipe(selection, today);
  const list = rows
    .filter((t) => filter(t) && (recorte || !active || t.kind === active.kind))
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  return (
    <section className="space-y-3 border-t pt-3">
      {groups.length > 0 && (
        <>
          <h3 className="font-semibold">Atrasos por tipo de tarefa</h3>
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <button
                type="button"
                className="rounded-lg border p-3 text-left aria-pressed:border-primary aria-pressed:bg-muted"
                key={g.kind}
                aria-pressed={!recorte && active === g}
                onClick={() => {
                  limpar();
                  setKind(g.kind);
                  setLimit(8);
                }}
              >
                <strong>
                  {labels[g.kind] ?? g.kind} · {g.late}
                </strong>
                <span className="block text-xs">
                  {g.free} sem responsável · Prazo mais antigo {formatLocalDate(g.first)}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          {recorte
            ? recorte.nome + " · " + metricas[recorte.metrica]
            : active
              ? (labels[active.kind] ?? active.kind) + " em atraso"
              : "Todas em atraso"}{" "}
          ({list.length})
        </strong>
        {(recorte || active) && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              limpar();
              setKind("");
              setLimit(8);
            }}
          >
            Ver todos os atrasos
          </Button>
        )}
      </div>
      {!list.length && <p>Nenhuma tarefa neste filtro.</p>}
      {list.slice(0, limit).map((t) => (
        <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <div className="min-w-0 break-words">
            <strong>{t.title}</strong>
            <p className="text-xs text-muted-foreground">
              Prazo {formatLocalDate(t.due_date)} ·{" "}
              {t.status === "concluida"
                ? "Concluída por " + (t.done_by_name ?? "usuário não identificado")
                : (t.claimed_name ?? t.assigned_name ?? "Sem responsável")}
            </p>
          </div>
          <div className="flex gap-2">
            {t.status === "pendente" && (!t.assigned_to || t.assigned_to !== t.claimed_by) && (
              <Button size="sm" variant="outline" onClick={() => setTask(t)}>
                {t.claimed_by ? "Reatribuir" : "Atribuir"}
              </Button>
            )}
            <Button size="sm" asChild>
              <Link to="/tarefas" search={{ foco: t.id }}>
                Abrir tarefa
              </Link>
            </Button>
          </div>
        </div>
      ))}
      {list.length > limit && (
        <Button variant="link" onClick={() => setLimit(limit + 8)}>
          Mostrar mais
        </Button>
      )}
      {task && (
        <AtribuirTarefa
          tarefa={task}
          fechar={() => setTask(null)}
          atualizar={() => {
            for (const k of ["tarefas", "tarefas-badge", "dashboard-geral", "alerts-feed"])
              void qc.invalidateQueries({ queryKey: [k] });
          }}
        />
      )}
    </section>
  );
}
