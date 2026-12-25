import { saveFeedback } from "@/lib/save-feedback";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { holidaysFn, saveHolidayFn } from "@/lib/api/conferences.functions";
import { holidaySchema } from "@/lib/conference-rules";
import { todayBR, formatLocalDate } from "@/lib/chip-rules";
import { can } from "@/lib/user-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
export const Route = createFileRoute("/_authenticated/feriados")({
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "feriados.gerenciar")) throw redirect({ to: "/painel" });
  },
  head: () => ({
    meta: [
      { title: "Feriados nacionais | CarBlock" },
      {
        name: "description",
        content: "Manutenção anual e revisão do calendário de cancelamentos.",
      },
      { property: "og:title", content: "Feriados nacionais | CarBlock" },
      { property: "og:description", content: "Calendário nacional e revisões de prazos CarBlock." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HolidaysPage,
});
function HolidaysPage() {
  const load = useServerFn(holidaysFn),
    save = useServerFn(saveHolidayFn),
    qc = useQueryClient();
  const [year, setYear] = useState(Number(todayBR().slice(0, 4))),
    [f, setF] = useState<{ day: string; name: string; active: boolean; revision: number } | null>(
      null,
    ),
    [error, setError] = useState("");
  const q = useQuery({ queryKey: ["holidays", year], queryFn: () => load({ data: { year } }) });
  const m = useMutation({
    mutationFn: () => {
      if (!f || !q.data) throw new Error("Calendário indisponível");
      return save({ data: { ...f, calendarRevision: q.data.calendarRevision } });
    },
    onSuccess: () => {
      saveFeedback.success("Calendário atualizado.");
      setF(null);
      for (const k of ["holidays", "conferences", "auditoria"])
        qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => {
      saveFeedback.error(e);
      setError(e.message);
    },
  });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between gap-3">
        <h1 className="text-2xl font-bold">Feriados nacionais</h1>
        <Button
          disabled={!q.data}
          onClick={() => {
            setError("");
            setF({ day: `${year}-01-01`, name: "", active: true, revision: 0 });
          }}
        >
          Adicionar feriado
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Feriados legais fixos e Sexta-feira da Paixão são calculados por ano, inclusive futuro.
        Pontos facultativos não entram automaticamente. Alterações recalculam cancelamentos
        pendentes; conferências anteriores mantêm a revisão usada.
      </p>
      <div className="flex items-center gap-3">
        <Label htmlFor="holiday-year">Ano</Label>
        <Input
          id="holiday-year"
          className="w-28"
          type="number"
          min={1900}
          max={9998}
          value={year}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= 1900 && v <= 9998) setYear(v);
          }}
        />
        <span className="text-sm text-muted-foreground">
          Revisão {q.data?.calendarRevision ?? "—"}
        </span>
      </div>
      {q.isPending && <p>Carregando…</p>}
      {q.error && (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
        </Alert>
      )}
      <div className="divide-y border-y">
        {q.data?.rows.map((h) => (
          <div key={h.day} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <span className="font-semibold">{formatLocalDate(h.day)}</span>
              <span className="ml-3">{h.name}</span>
              <div className="text-xs text-muted-foreground">
                {h.active ? "Considerado no prazo" : "Desativado"} ·{" "}
                {h.custom ? "Revisado" : "Padrão nacional"}
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError("");
                setF({ day: h.day, name: h.name, active: h.active, revision: h.revision });
              }}
            >
              Revisar
            </Button>
          </div>
        ))}
      </div>
      <Dialog
        open={!!f}
        onOpenChange={(o) => {
          if (!o) setF(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar revisão de feriado</DialogTitle>
            <DialogDescription>
              Esta alteração recalculará os prazos de todos os cancelamentos pendentes. A revisão do
              calendário será registrada na auditoria.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {f && (
            <>
              <Label htmlFor="holiday-date">Data</Label>
              <Input
                id="holiday-date"
                type="date"
                value={f.day}
                disabled={f.revision > 0}
                onChange={(e) => setF({ ...f, day: e.target.value })}
              />
              <Label htmlFor="holiday-name">Nome</Label>
              <Input
                id="holiday-name"
                value={f.name}
                maxLength={120}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
              <div className="flex items-center gap-2">
                <Checkbox
                  id="holiday-active"
                  checked={f.active}
                  onCheckedChange={(v) => setF({ ...f, active: v === true })}
                />
                <Label htmlFor="holiday-active">Considerar como feriado nacional</Label>
              </div>
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setF(null)}>
              Voltar
            </Button>
            <Button
              disabled={m.isPending}
              onClick={() => {
                if (!f || !q.data) return;
                const r = holidaySchema.safeParse({
                  ...f,
                  calendarRevision: q.data.calendarRevision,
                });
                if (!r.success) {
                  setError(r.error.issues[0]?.message ?? "Dados inválidos");
                  return;
                }
                m.mutate();
              }}
            >
              Confirmar revisão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
