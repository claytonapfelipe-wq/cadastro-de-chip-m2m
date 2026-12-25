import { syncReminders } from "@/lib/reminder-sync";
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { z } from "zod";
import { myTasksFn } from "@/lib/api/tasks.functions";

const intervals = [0, 15, 30, 60, 120, 240, 1440];
const settings = z.record(
  z.string(),
  z.object({
    minutes: z.number().refine((n) => intervals.includes(n)),
    high: z.boolean(),
    next: z.number().finite(),
  }),
);
type Settings = z.infer<typeof settings>;
type Task = {
  id: string;
  title: string;
  personal: boolean;
  status: string;
  claimed_by: string | null;
};
function read(key: string): Settings {
  return settings.parse(JSON.parse(localStorage.getItem(key) ?? "{}"));
}
export function owned(rows: Task[], user: string) {
  return rows.filter(
    (t) => t.personal === false && t.status === "pendente" && t.claimed_by === user,
  );
}
export function advance(rows: Task[], prefs: Settings, now: number) {
  const next: Settings = {};
  const due: Task[] = [];
  for (const row of rows) {
    const p = prefs[row.id];
    if (!p) continue;
    if (p.minutes && now >= p.next) {
      due.push(row);
      next[row.id] = { ...p, next: now + p.minutes * 60000 };
    } else next[row.id] = p;
  }
  return { next, due };
}

export function useTeamReminders(user: string) {
  const list = useServerFn(myTasksFn);
  const key = "carblock:team:v1:" + user;
  const [prefs, setPrefs] = useState<Settings>({});
  const [error, setError] = useState(false);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const q = useQuery({
    queryKey: ["tarefas", "minhas", user],
    queryFn: () => list({ data: { situacao: "minhas" } }),
    refetchInterval: 60000,
    refetchOnMount: "always",
  });
  const rows = owned(q.data?.rows ?? [], user).sort(
    (a, b) => Number(!!prefs[b.id]?.high) - Number(!!prefs[a.id]?.high),
  );
  useEffect(() => {
    if (!q.data || !q.isFetchedAfterMount || q.isError || q.isFetching || document.hidden) return;
    try {
      const tasks = owned(q.data.rows, user);
      const saved = read(key);
      const { next, due } = advance(tasks, saved, Date.now());
      if (due.length || Object.keys(next).length !== Object.keys(saved).length)
        localStorage.setItem(key, JSON.stringify(next));
      setPrefs(next);
      setError(false);
      if (due.length) {
        const urgent = due.filter((t) => next[t.id]?.high).length;
        toast(urgent ? "Prioridade alta · Tarefas da equipe" : "Tarefas da equipe", {
          id: "team-" + user,
          description:
            due.length === 1
              ? "Você tem uma tarefa pendente. Confira o sino."
              : `Você tem ${due.length} tarefas pendentes, ${urgent} com prioridade alta. Confira o sino.`,
        });
      }
    } catch {
      setError(true);
    }
  }, [key, user, q.data, q.dataUpdatedAt, q.isFetchedAfterMount, q.isError, q.isFetching]);

  useEffect(() => {
    if (!q.data || q.isFetching || q.isError || busy) return;
    let active = true;
    const version = revision.current;
    void syncReminders(user).then((remote) => {
      if (!active || version !== revision.current) return;
      setOnline(!!remote);
      if (!remote) return;
      try {
        const saved = read(key);
        for (const task of owned(q.data.rows, user)) {
          const item = remote.tasks[task.id];
          if (!item) continue;
          const prior = saved[task.id];
          saved[task.id] = {
            ...item,
            next: prior?.minutes === item.minutes ? prior.next : Date.now() + item.minutes * 60000,
          };
        }
        localStorage.setItem(key, JSON.stringify(saved));
        setPrefs(saved);
      } catch {
        setError(true);
      }
    });
    return () => {
      active = false;
    };
  }, [key, user, q.data, q.dataUpdatedAt, q.isFetching, q.isError, busy]);
  async function change(id: string, patch: { minutes?: number; high?: boolean }) {
    try {
      const all = read(key);
      const p = all[id] ?? { minutes: 0, high: false, next: 0 };
      all[id] = {
        ...p,
        ...patch,
        next: patch.minutes === undefined ? p.next : Date.now() + patch.minutes * 60000,
      };
      localStorage.setItem(key, JSON.stringify(all));
      setPrefs(all);
      revision.current++;
      if (online) setBusy(true);
      const remote = await syncReminders(user, {
        task: id,
        minutes: all[id].minutes,
        high: all[id].high,
      });
      setOnline(!!remote);
      setBusy(false);
      setError(false);
    } catch {
      setError(true);
    }
  }
  if (!rows.length || q.isError) return null;
  return (
    <details className="mb-2 rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Tarefas comigo ({rows.length})</summary>
      <p className="my-2 text-xs text-muted-foreground">
        {online
          ? "Preferências sincronizadas. Configure o push em Minha agenda."
          : "Avisos locais com o sistema aberto."}{" "}
        A prioridade alta aparece primeiro. Ao devolver ou concluir, os avisos param.
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          Não foi possível acessar as preferências deste navegador.
        </p>
      )}
      <div className="max-h-64 divide-y overflow-auto">
        {rows.map((t) => (
          <fieldset disabled={busy} key={t.id} className="min-w-0 py-2">
            <legend className="break-words pt-2 font-medium">{t.title}</legend>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={!!prefs[t.id]?.high}
                  onChange={(e) => change(t.id, { high: e.target.checked })}
                />
                Prioridade alta
              </label>
              <select
                className="rounded-md border bg-background p-2 text-xs"
                aria-label={"Intervalo de avisos para " + t.title}
                value={prefs[t.id]?.minutes ?? 0}
                onChange={(e) => change(t.id, { minutes: Number(e.target.value) })}
              >
                {intervals.map((n) => (
                  <option key={n} value={n}>
                    {!n
                      ? "Sem avisos"
                      : n === 1440
                        ? "A cada 24 h"
                        : n < 60
                          ? `A cada ${n} min`
                          : `A cada ${n / 60} h`}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
        ))}
      </div>
    </details>
  );
}
