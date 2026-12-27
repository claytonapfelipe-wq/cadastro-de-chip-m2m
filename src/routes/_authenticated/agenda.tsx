import { DisputeTasks } from "@/components/app/DisputeTasks";
import { atingiuLimite, resumoAgenda } from "@/lib/agenda-summary";
import { lembreteDeTeste } from "@/lib/reminder-test";
import { CartaoAparelho } from "@/components/app/AparelhoNotificacoes";
import { saveFeedback } from "@/lib/save-feedback";
import { AgendaDefaults, readDefaults } from "@/components/app/AgendaDefaults";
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
  Pencil,
  History,
} from "lucide-react";
import {
  myPersonalTasksFn,
  createPersonalTaskFn,
  deletePersonalTaskFn,
  completePersonalTaskFn,
  personalTaskSchema,
  personalTaskEditSchema,
  updatePersonalTaskFn,
  personalTaskHistoryFn,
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
import { formatDateTimeBR } from "@/lib/datetime";
import { formatLocalDate } from "@/lib/chip-rules";

export const Route = createFileRoute("/_authenticated/agenda")({
  head: () => ({
    meta: [
      { title: "Minha agenda | CarBlock" },
      { name: "description", content: "Lembretes e rotinas pessoais de cada colaborador." },
      { property: "og:title", content: "Minha agenda | CarBlock" },
      { property: "og:description", content: "Lembretes e histórico privados da sua agenda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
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
  const { me } = Route.useRouteContext();
  const qc = useQueryClient();
  const listar = useServerFn(myPersonalTasksFn);
  const criar = useServerFn(createPersonalTaskFn);
  const cancelar = useServerFn(deletePersonalTaskFn);
  const concluir = useServerFn(completePersonalTaskFn);
  const editar = useServerFn(updatePersonalTaskFn);
  const historico = useServerFn(personalTaskHistoryFn);
  const [edicao, setEdicao] = useState<{ id: string; revision: number } | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [historicoId, setHistoricoId] = useState<string | null>(null);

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
    queryKey: ["agenda-pessoal", me.id, verConcluidas],
    queryFn: () => listar({ data: { incluirConcluidas: verConcluidas } }),
    refetchInterval: 60_000,
  });

  const h = useQuery({
    queryKey: ["agenda-historico", me.id, historicoId],
    queryFn: () => historico({ data: { id: historicoId! } }),
    enabled: historicoId !== null,
    retry: false,
  });
  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["agenda-pessoal"] });
    void qc.invalidateQueries({ queryKey: ["agenda-historico"] });
  };
  const dadosFormulario = () => ({
    title: f.title, detail: f.detail, due_date: f.due_date, repeat: f.repeat,
    weekday: f.repeat === "semanal" ? Number(f.weekday) : undefined,
    month_day: f.repeat === "mensal" ? Number(f.month_day) : undefined,
    remind_time: f.remind_time,
    reminder_interval_minutes: Number(f.reminder_interval_minutes),
    reminder_limit: Number(f.reminder_limit),
  });
  const mEditar = useMutation({
    mutationFn: () => {
      if (!edicao) throw new Error("Abra o lembrete novamente.");
      return editar({ data: personalTaskEditSchema.parse({
        ...dadosFormulario(), id: edicao.id, expected_revision: edicao.revision, reason: justificativa,
      }) });
    },
    onSuccess: () => {
      saveFeedback.success("Lembrete atualizado."); recarregar(); setAberto(false); setEdicao(null); setErro(null);
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  const mCriar = useMutation({
    mutationFn: () =>
      criar({
        data: personalTaskSchema.parse(dadosFormulario()),
      }),
    onSuccess: () => {
      saveFeedback.success(f.repeat === "uma_vez"
        ? `Lembrete salvo para ${formatLocalDate(f.due_date)} às ${f.remind_time} (São Paulo).`
        : "Lembrete recorrente salvo na agenda.");
      recarregar();
      setAberto(false);
      setF({ ...f, title: "", detail: "" });
      setErro(null);
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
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

  function novoLembrete(defaults: ReturnType<typeof readDefaults>, teste = false) {
    setEdicao(null);
    setErro(null);
    setJustificativa("");
    setF(teste ? lembreteDeTeste() : { title: "", detail: "", due_date: hoje, repeat: "uma_vez", weekday: "1", month_day: "1", ...defaults });
    setAberto(true);
  }

  const linhas = q.data ?? [];
  const resumo = resumoAgenda(linhas);
  const [filtrarLimite, setFiltrarLimite] = useState(false);
  const filtrando = filtrarLimite && resumo.semAvisos.length > 0;
  const visiveis = filtrando ? resumo.semAvisos : linhas;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Meu espaço
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Minha agenda</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Seus lembretes são privados. Os avisos chegam de segunda a sexta, das 9h às 18h (Brasília), exceto feriados nacionais e 11 de fevereiro, aniversário de Araucária. Fora desse período, as pendências ficam para o próximo expediente.
          </p>
        </div>
        <Button onClick={() => novoLembrete(readDefaults(me.id))}>
          <Plus className="mr-1.5 h-4 w-4" /> Novo lembrete
        </Button>
      </div>

      {me.role === "administrador" && <DisputeTasks />}
      <AgendaDefaults key={me.id} id={me.id} onCreate={novoLembrete} />

      <details className="rounded-xl border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Testar notificações com o aplicativo fechado</summary>
        <div className="mt-3 space-y-3">
          <p>Confira o registro deste aparelho e teste o recebimento abaixo.</p>
          <CartaoAparelho compacto />
          <p className="text-muted-foreground">
            Para testar o agendamento, abra o formulário, confira o horário de São Paulo e clique em
            “Salvar lembrete”. Feche o aplicativo e aguarde o aviso. O teste fica na sua agenda e
            pode ser concluído ou cancelado.
          </p>
          <Button variant="outline" className="h-auto whitespace-normal" onClick={() => novoLembrete(readDefaults(me.id), true)}>
            <Clock className="mr-2 size-4" /> Preparar teste em 5 minutos
          </Button>
        </div>
      </details>

      {erro && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {erro}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { k: "abertos", label: "Em aberto", n: resumo.abertas, Icon: CalendarClock },
          { k: "atrasados", label: "Atrasados", n: resumo.atrasadas, Icon: Clock },
          { k: "rotinas", label: "Rotinas ativas", n: resumo.rotinas, Icon: Repeat },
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

      {resumo.semAvisos.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
          <div role="status">
            <p className="font-semibold">
              {resumo.semAvisos.length === 1
                ? "1 lembrete atingiu o limite de avisos"
                : resumo.semAvisos.length + " lembretes atingiram o limite de avisos"}
            </p>
            <p className="text-sm text-muted-foreground">
              Reagende para receber novos avisos ou conclua o que já foi feito.
            </p>
          </div>
          <Button size="sm" variant="outline" aria-pressed={filtrando}
            onClick={() => setFiltrarLimite(!filtrando)}>
            {filtrando ? "Remover filtro" : "Ver só esses lembretes"}
          </Button>
        </div>
      )}

      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => {
          setFiltrarLimite(false);
          setVerConcluidas((v) => !v);
        }}>
          {verConcluidas ? "Mostrar só em aberto" : "Mostrar concluídos e cancelados"}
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
          {visiveis.map((t) => (
            <Card key={t.id} className={t.atrasada ? "border-destructive/40" : ""}>
              <CardContent className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-4 sm:flex sm:flex-wrap">
                <span className="rounded-xl bg-accent p-2">
                  {t.repeat_kind && t.repeat_kind !== "uma_vez" ? (
                    <Repeat className="h-4 w-4 text-primary" />
                  ) : (
                    <BellRing className="h-4 w-4 text-primary" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words font-semibold">{t.title}</span>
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
                  {atingiuLimite(t) && (
                    <p className="mt-1 text-sm font-medium text-destructive">
                      Limite de avisos atingido. Reagende ou conclua o lembrete.
                    </p>
                  )}
                  {t.detail && <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">
                    para {formatLocalDate(t.due_date)}
                    {t.remind_time ? " às " + t.remind_time.slice(0,5) : ""}
                    {t.status==="cancelada"?" · cancelado":""}
                    {t.status==="pendente"&&t.remind_time ? " · "+t.reminders_sent+"/"+t.reminder_limit+" aviso(s) enviado(s)" : ""}
                  </p>
                </div>
                <div className="col-span-2 flex flex-wrap gap-2 sm:ml-auto">
                  <Button size="sm" variant="outline" onClick={() => setHistoricoId(t.id)}
                    aria-label={"Histórico de " + t.title}>
                    <History className="mr-1.5 h-4 w-4" /> Histórico
                  </Button>
                {t.status === "pendente" && (<>
                    <Button size="sm" variant="outline" disabled={!t.personal_revision}
                      title={!t.personal_revision ? "Aplique a migração Fase 2B para habilitar edição." : "Editar ou reagendar"}
                      onClick={() => {
                        if (!t.personal_revision) return;
                        setEdicao({ id: t.id, revision: t.personal_revision }); setJustificativa(""); setErro(null);
                        setF({ title: t.title, detail: t.detail ?? "", due_date: t.due_date,
                          repeat: t.repeat_kind ?? "uma_vez", weekday: String(t.repeat_weekday ?? 1),
                          month_day: String(t.repeat_day ?? 1), remind_time: t.remind_time?.slice(0,5) ?? "09:00",
                          reminder_interval_minutes: String(t.reminder_interval_minutes), reminder_limit: String(t.reminder_limit) });
                        setAberto(true);
                      }}>
                      <Pencil className="mr-1.5 h-4 w-4" /> Editar / Reagendar
                    </Button>
                    <Button size="sm" variant="ghost" title="Cancelar, preservando o histórico" aria-label={"Cancelar lembrete " + t.title}
                      onClick={() => mCancelar.mutate(t.id)} disabled={mCancelar.isPending}>
                      <XCircle className="h-4 w-4" />
                    </Button>
                    <Button size="sm" onClick={() => mConcluir.mutate(t.id)} disabled={mConcluir.isPending}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Concluir
                    </Button>
                </>)}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{edicao ? "Editar / Reagendar lembrete" : "Novo lembrete"}</DialogTitle>
            <DialogDescription>
              Só você vê. Horários de São Paulo. A tarefa recorrente será renovada quando você concluir.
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
              <Label htmlFor="a-repeat">Repetir</Label>
              <Select
                value={f.repeat}
                onValueChange={(v) => setF({ ...f, repeat: v as typeof f.repeat })}
              >
                <SelectTrigger id="a-repeat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="uma_vez">Uma vez só</SelectItem>
                  <SelectItem value="semanal">Toda semana</SelectItem>
                  <SelectItem value="mensal">Todo mês</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(edicao || f.repeat === "uma_vez") && (
              <div className="space-y-1.5">
                <Label htmlFor="a-date">Data</Label>
                <Input
                  id="a-date"
                  type="date"
                  value={f.due_date}
                  min={edicao ? undefined : hoje}
                  onChange={(e) => setF({ ...f, due_date: e.target.value })}
                />
              </div>
            )}

            {f.repeat === "semanal" && (
              <div className="space-y-1.5">
                <Label htmlFor="a-weekday">Dia da semana</Label>
                <Select value={f.weekday} onValueChange={(v) => setF({ ...f, weekday: v })}>
                  <SelectTrigger id="a-weekday">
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
                <Label htmlFor="a-monthday">Dia do mês</Label>
                <Select value={f.month_day} onValueChange={(v) => setF({ ...f, month_day: v })}>
                  <SelectTrigger id="a-monthday">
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
                <Label htmlFor="a-interval">Reavisar a cada</Label>
                <Select value={f.reminder_interval_minutes} onValueChange={v=>setF({...f,reminder_interval_minutes:v})}>
                  <SelectTrigger id="a-interval"><SelectValue/></SelectTrigger>
                  <SelectContent>
                    {Array.from(new Set([15,30,60,120,240,1440,Number(f.reminder_interval_minutes)])).sort((a,b)=>a-b).map(min=><SelectItem key={min} value={String(min)}>{min===1440?"24 horas":min+" min"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="a-limit">Quantidade de avisos</Label>
                <Select value={f.reminder_limit} onValueChange={v=>setF({...f,reminder_limit:v})}>
                  <SelectTrigger id="a-limit"><SelectValue/></SelectTrigger>
                  <SelectContent>
                    {Array.from(new Set([1,2,3,5,10,20,Number(f.reminder_limit)])).sort((a,b)=>a-b).map(n=><SelectItem key={n} value={String(n)}>{n} aviso(s)</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Os avisos aparecem no sininho e, se você ativou as notificações, nos aparelhos autorizados.
            </p>
            {edicao && <div className="space-y-1.5">
              <Label htmlFor="a-reason">Justificativa da alteração (obrigatória)</Label>
              <Input id="a-reason" value={justificativa} maxLength={600} required
                onChange={e => setJustificativa(e.target.value)} />
              <p className="text-xs text-muted-foreground">Somente mudanças na data, hora ou repetição reiniciam os avisos enviados.</p>
            </div>}
            {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => edicao ? mEditar.mutate() : mCriar.mutate()}
              disabled={mCriar.isPending || mEditar.isPending || f.title.trim().length < 3 || (!!edicao && !justificativa.trim())}
            >
              {mCriar.isPending || mEditar.isPending ? "Salvando…" : edicao ? "Salvar alterações" : "Salvar lembrete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={historicoId !== null} onOpenChange={v => { if (!v) setHistoricoId(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Histórico privado do lembrete</DialogTitle>
            <DialogDescription>Somente você pode consultar. Datas e horários de São Paulo.</DialogDescription>
          </DialogHeader>
          {h.isPending ? <Spinner label="Carregando histórico…" /> : h.isError ?
            <p role="alert">Não foi possível carregar o histórico. Verifique se a migração Fase 2B foi aplicada.
              <Button variant="outline" onClick={() => h.refetch()}>Tentar novamente</Button></p> :
            !h.data?.length ? <p>Nenhuma alteração registrada desde a Fase 2B. Registros anteriores não foram reconstruídos.</p> :
            <ol className="space-y-4">{h.data.map(e => <li key={e.id} className="rounded-lg border p-3">
              <p className="font-semibold">{ACOES[e.action] ?? e.action}</p>
              <p className="text-xs text-muted-foreground">{e.actor_name} · {formatDateTimeBR(e.created_at)}</p>
              {e.reason && <p className="mt-2 break-words text-sm">Justificativa: {e.reason}</p>}
              <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                <Snapshot titulo="Antes" dados={e.before_data} />
                <Snapshot titulo="Depois" dados={e.after_data} />
              </div>
            </li>)}</ol>}
        </DialogContent>
      </Dialog>
    </div>
  );
}


const ACOES: Record<string,string> = { criado: "Criado", editado: "Editado", reagendado: "Reagendado", concluido: "Concluído", cancelado: "Cancelado", reaberto: "Reaberto" };
function Snapshot({ titulo, dados }: { titulo: string; dados: Record<string, unknown> | null }) {
  const text = (key: string) => dados?.[key] == null ? "—" : String(dados[key]);
  return <section className="min-w-0 rounded-md bg-muted/40 p-2 text-sm">
    <h3 className="font-semibold">{titulo}</h3>
    {!dados ? <p>Não havia lembrete.</p> : <dl className="space-y-1 break-words">
      <div><dt className="text-muted-foreground">Título</dt><dd>{text("title")}</dd></div>
      <div><dt className="text-muted-foreground">Anotação</dt><dd className="whitespace-pre-wrap">{text("detail")}</dd></div>
      <div><dt className="text-muted-foreground">Data e hora</dt><dd>{formatLocalDate(text("due_date"))} às {text("remind_time").slice(0,5)}</dd></div>
      <div><dt className="text-muted-foreground">Repetição</dt><dd>{REPETIR[text("repeat_kind")] ?? "—"}{text("repeat_kind") === "semanal" ? " · " + DIAS[Number(text("repeat_weekday"))] : text("repeat_kind") === "mensal" ? " · dia " + text("repeat_day") : ""}</dd></div>
      <div><dt className="text-muted-foreground">Avisos</dt><dd>A cada {text("reminder_interval_minutes")} min · limite {text("reminder_limit")} · enviados {text("reminders_sent")}</dd></div>
      <div><dt className="text-muted-foreground">Situação</dt><dd>{{ pendente: "Pendente", concluida: "Concluído", cancelada: "Cancelado" }[text("status")] ?? text("status")}</dd></div>
      <div><dt className="text-muted-foreground">Próximo aviso</dt><dd>{formatDateTimeBR(typeof dados["next_reminder_at"] === "string" ? dados["next_reminder_at"] : null)}</dd></div>
    </dl>}
  </section>;
}
