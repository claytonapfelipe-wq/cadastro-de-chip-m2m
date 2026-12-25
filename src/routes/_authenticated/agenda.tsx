import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  Repeat,
  XCircle,
  BellRing,
  NotebookPen,
} from "lucide-react";
import {
  myPersonalTasksFn,
  createPersonalTaskFn,
  deletePersonalTaskFn,
  completePersonalTaskFn,
  personalTaskSchema,
} from "@/lib/api/tasks.functions";
import { Spinner } from "@/components/app/Loading";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { formatLocalDate } from "@/lib/chip-rules";

export const Route = createFileRoute("/_authenticated/agenda")({
  head: () => ({
    meta: [
      { title: "Minha agenda | CarBlock" },
      { name: "description", content: "Lembretes e rotinas pessoais de cada colaborador." },
    ],
  }),
  component: Agenda,
});

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const REPETIR: Record<string, string> = {
  uma_vez: "Uma vez",
  semanal: "Toda semana",
  mensal: "Todo mês",
};

export function Agenda() {
  const qc = useQueryClient();
  const listar = useServerFn(myPersonalTasksFn);
  const criar = useServerFn(createPersonalTaskFn);
  const cancelar = useServerFn(deletePersonalTaskFn);
  const concluir = useServerFn(completePersonalTaskFn);

  const [aberto, setAberto] = useState(false);
  const [verConcluidas, setVerConcluidas] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  const [f, setF] = useState({
    title: "",
    detail: "",
    due_date: hoje,
    repeat: "uma_vez" as "uma_vez" | "semanal" | "mensal",
    weekday: String(new Date().getDay()),
    month_day: String(new Date().getDate()),
    remind_time: "09:00",
    reminder_interval_minutes: "60",
    reminder_limit: "3",
  });

  const q = useQuery({
    queryKey: ["agenda-pessoal", verConcluidas],
    queryFn: () => listar({ data: { incluirConcluidas: verConcluidas } }),
    refetchInterval: 60_000,
  });

  const recarregar = () => qc.invalidateQueries({ queryKey: ["agenda-pessoal"] });

  const mCriar = useMutation({
    mutationFn: () =>
      criar({
        data: personalTaskSchema.parse({
          title: f.title,
          detail: f.detail || undefined,
          due_date: f.due_date,
          repeat: f.repeat,
          weekday: f.repeat === "semanal" ? Number(f.weekday) : undefined,
          month_day: f.repeat === "mensal" ? Number(f.month_day) : undefined,
          remind_time: f.remind_time,
          reminder_interval_minutes: Number(f.reminder_interval_minutes),
          reminder_limit: Number(f.reminder_limit),
        }),
      }),
    onSuccess: () => {
      recarregar();
      setAberto(false);
      setF({ ...f, title: "", detail: "" });
      setErro(null);
    },
    onError: (e: Error) => setErro(e.message),
  });

  const mConcluir = useMutation({
    mutationFn: (id: string) => concluir({ data: { id } }),
    onSuccess: () => { recarregar(); setErro(null); },
    onError: (e: Error) => setErro(e.message),
  });

  const mCancelar = useMutation({
    mutationFn: (id: string) => cancelar({ data: { id } }),
    onSuccess: () => { recarregar(); setErro(null); },
    onError: (e: Error) => setErro(e.message),
  });

  const linhas = q.data ?? [];
  const atrasadas = linhas.filter((t) => t.atrasada);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Meu espaço
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Minha agenda</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Seus lembretes e rotinas. Só você vê. Os avisos aparecem no sininho do sistema no horário programado.
          </p>
        </div>
        <Button onClick={() => setAberto(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Novo lembrete
        </Button>
      </div>

      {erro && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {erro}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { k: "abertos", label: "Em aberto", n: linhas.filter((t) => t.status === "pendente").length, Icon: CalendarClock },
          { k: "atrasados", label: "Atrasados", n: atrasadas.length, Icon: Clock },
          { k: "rotinas", label: "Rotinas ativas", n: linhas.filter((t) => t.repeat_kind !== "uma_vez" && t.repeat_kind).length, Icon: Repeat },
        ].map(({ k, label, n, Icon }) => (
          <Card key={k}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{label}</span>
                <Icon className={"h-4 w-4 " + (k === "atrasados" && n > 0 ? "text-destructive" : "text-muted-foreground")} />
              </div>
              <div className="mt-2 text-3xl font-bold tabular-nums">
                {q.isPending ? "—" : n}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => setVerConcluidas((v) => !v)}>
          {verConcluidas ? "Mostrar só em aberto" : "Mostrar também as concluídas"}
        </Button>
      </div>

      {q.isPending ? (
        <Spinner label="Carregando sua agenda…" />
      ) : q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar. <Button size="sm" variant="outline" onClick={() => q.refetch()}>Tentar novamente</Button>
        </p>
      ) : !linhas.length ? (
        <Card>
          <CardContent className="py-14 text-center">
            <NotebookPen className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="font-semibold">Nada anotado ainda</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Use “Novo lembrete” para marcar algo para daqui uma semana, um mês, ou criar uma
              rotina que se repete.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {linhas.map((t) => (
            <Card key={t.id} className={t.atrasada ? "border-destructive/40" : ""}>
              <CardContent className="flex flex-wrap items-center gap-3 p-4">
                <span className="rounded-xl bg-accent p-2">
                  {t.repeat_kind && t.repeat_kind !== "uma_vez" ? (
                    <Repeat className="h-4 w-4 text-primary" />
                  ) : (
                    <BellRing className="h-4 w-4 text-primary" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t.title}</span>
                    {t.repeat_kind && t.repeat_kind !== "uma_vez" && (
                      <Badge variant="secondary">
                        {REPETIR[t.repeat_kind]}
                        {t.repeat_kind === "semanal" && t.repeat_weekday !== null
                          ? " · " + DIAS[t.repeat_weekday]
                          : ""}
                        {t.repeat_kind === "mensal" && t.repeat_day ? " · dia " + t.repeat_day : ""}
                      </Badge>
                    )}
                    {t.atrasada && <Badge variant="destructive">Atrasado</Badge>}
                    {t.status === "concluida" && (
                      <Badge variant="outline" className="border-green-600 text-green-700">
                        Feito
                      </Badge>
                    )}
                  </div>
                  {t.detail && <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">
                    para {formatLocalDate(t.due_date)}
                    {t.remind_time ? " às " + t.remind_time.slice(0,5) : ""}
                    {t.status==="cancelada"?" · cancelado":""}
                    {t.status==="pendente"&&t.remind_time ? " · "+t.reminders_sent+"/"+t.reminder_limit+" aviso(s) enviado(s)" : ""}
                  </p>
                </div>
                {t.status === "pendente" && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" title="Cancelar, preservando o histórico"
                      onClick={() => mCancelar.mutate(t.id)} disabled={mCancelar.isPending}>
                      <XCircle className="h-4 w-4" />
                    </Button>
                    <Button size="sm" onClick={() => mConcluir.mutate(t.id)} disabled={mConcluir.isPending}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Concluir
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo lembrete</DialogTitle>
            <DialogDescription>
              Só você vê. A tarefa recorrente será renovada quando você concluir.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="a-title">O que precisa fazer</Label>
              <Input
                id="a-title"
                value={f.title}
                placeholder="Ex.: Renovar o contrato da Vivo"
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="a-detail">Anotação (opcional)</Label>
              <Input
                id="a-detail"
                value={f.detail}
                onChange={(e) => setF({ ...f, detail: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Repetir</Label>
              <Select
                value={f.repeat}
                onValueChange={(v) => setF({ ...f, repeat: v as typeof f.repeat })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="uma_vez">Uma vez só</SelectItem>
                  <SelectItem value="semanal">Toda semana</SelectItem>
                  <SelectItem value="mensal">Todo mês</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {f.repeat === "uma_vez" && (
              <div className="space-y-1.5">
                <Label htmlFor="a-date">Data</Label>
                <Input
                  id="a-date"
                  type="date"
                  value={f.due_date}
                  min={hoje}
                  onChange={(e) => setF({ ...f, due_date: e.target.value })}
                />
              </div>
            )}

            {f.repeat === "semanal" && (
              <div className="space-y-1.5">
                <Label>Dia da semana</Label>
                <Select value={f.weekday} onValueChange={(v) => setF({ ...f, weekday: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIAS.map((d, i) => (
                      <SelectItem key={d} value={String(i)}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {f.repeat === "mensal" && (
              <div className="space-y-1.5">
                <Label>Dia do mês</Label>
                <Select value={f.month_day} onValueChange={(v) => setF({ ...f, month_day: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        dia {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Até o dia 28, para funcionar em todos os meses.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="a-time">Hora do lembrete</Label>
                <Input id="a-time" type="time" value={f.remind_time}
                  onChange={e=>setF({...f,remind_time:e.target.value})}/>
              </div>
              <div className="space-y-1.5">
                <Label>Reavisar a cada</Label>
                <Select value={f.reminder_interval_minutes} onValueChange={v=>setF({...f,reminder_interval_minutes:v})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>
                    {[15,30,60,120,240,1440].map(min=><SelectItem key={min} value={String(min)}>{min===1440?"24 horas":min+" min"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Quantidade de avisos</Label>
                <Select value={f.reminder_limit} onValueChange={v=>setF({...f,reminder_limit:v})}>
                  <SelectTrigger><SelectValue/></SelectTrigger>
                  <SelectContent>
                    {[1,2,3,5,10,20].map(n=><SelectItem key={n} value={String(n)}>{n} aviso(s)</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Os avisos são internos, no sininho. A tarefa fica no histórico até ser concluída ou cancelada.
            </p>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => mCriar.mutate()}
              disabled={mCriar.isPending || f.title.trim().length < 3}
            >
              {mCriar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
