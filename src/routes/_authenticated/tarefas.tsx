import { DisputeTasks } from "@/components/app/DisputeTasks";
import { filtroEquipe, metricas, ordenarDestinos, type Recorte } from "@/lib/produtividade";
import { formatDateTimeBR } from "@/lib/datetime";
import { noticeTargetsFn } from "@/lib/api/settings.functions";
import { toast } from "sonner";
import { Produtividade } from "@/components/app/Produtividade";
import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ClipboardList,
  CheckCircle2,
  Clock,
  AlertTriangle,
  PhoneCall,
  Power,
  RotateCcw,
  ListChecks,
  Plus,
  Hand,
  Users,
  Undo2,
  CalendarClock,
  PackagePlus,
  RefreshCw,
  Wrench,
} from "lucide-react";
import {
  assignTaskFn,
  myTasksFn,
  setTaskStatusFn,
  syncTasksFn,
  saveTaskFn,
  claimTaskFn,
  releaseTaskFn,
  taskFilterSchema,
  confirmTaskResultFn,
  gerarPendenciasFn,
} from "@/lib/api/tasks.functions";
import { Spinner } from "@/components/app/Loading";
import { Card, CardContent } from "@/components/ui/card";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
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
import { formatLocalDate, todayBR } from "@/lib/chip-rules";
import { jornadaHojeFn } from "@/lib/api/tasks.functions";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/tarefas")({
  head: () => ({
    meta: [
      { title: "Tarefas do dia | CarBlock" },
      { name: "description", content: "Tarefas diárias de conferência de linhas M2M." },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { gestao?: boolean; foco?: string } =>
    typeof search["foco"] === "string" && /^[a-f0-9-]{36}$/i.test(search["foco"]) ? { foco: search["foco"] } :
    search["gestao"] === true ? { gestao: true } : {},
  component: QuadroTarefas,
});

const TIPO: Record<string, { label: string; Icon: typeof PhoneCall; cor: string }> = {
  conferir_cancelamento: {
    label: "Cancelamento",
    Icon: PhoneCall,
    cor: "status-em_cancelamento",
  },
  conferir_ativacao: { label: "Ativação", Icon: Power, cor: "status-ativo" },
  conferir_reativacao: { label: "Reativação", Icon: RotateCcw, cor: "status-reativacao" },
  estoque_baixo: { label: "Estoque", Icon: PackagePlus, cor: "status-em_cancelamento" },
  agenda_vencida: { label: "Agenda vencida", Icon: CalendarClock, cor: "status-cancelado" },
  agenda_hoje: { label: "Agenda de hoje", Icon: CalendarClock, cor: "status-aguardando_ativacao" },
  manual: { label: "Tarefa", Icon: ListChecks, cor: "status-aguardando_ativacao" },
};

function QuadroTarefas() {
  const { gestao, foco } = Route.useSearch();
  const navigate = Route.useNavigate();
  return <Tarefas foco={foco ?? ""} gestao={gestao === true}
    sairGestao={() => void navigate({ search: {}, replace: true })} />;
}

export function Tarefas({ foco, gestao, sairGestao }: { foco?: string; gestao?: boolean; sairGestao?: () => void }) {
  const qc = useQueryClient();
  const myTasks = useServerFn(myTasksFn);
  const setStatus = useServerFn(setTaskStatusFn);
  const sync = useServerFn(syncTasksFn);
  const saveTask = useServerFn(saveTaskFn);
  const claim = useServerFn(claimTaskFn);
  const release = useServerFn(releaseTaskFn);

  const hoje = todayBR();
  const [recorte, setRecorte] = useState<Recorte | null>(null);
  const [busca, setBusca] = useState("");
  const [prazo, setPrazo] = useState("todos");
  const equipe = foco || gestao ? null : recorte;

  const [escolha, alterarSituacao] = useState<"abertas" | "minhas" | "concluidas" | "todas" | "sistema">(
    "abertas",
  );
  const situacao = gestao || foco ? "abertas" : escolha;
  function setSituacao(valor: typeof situacao) {
    if (gestao || foco) sairGestao?.();
    setRecorte(null);
    setPrazo("todos");
    setBusca("");
    alterarSituacao(valor);
  }
  const [atribuir, setAtribuir] = useState<{id:string; title:string; claimed_by:string|null; claimed_name:string|null; assigned_to:string|null} | null>(null);
  const [concluir, setConcluir] = useState<{ id: string; title: string; kind: string; chipId: string | null } | null>(null);
  const [resultado, setResultado] = useState<"cancelado" | "nao_cancelado" | "reativado" | "">("");
  const [dataReativ, setDataReativ] = useState(todayBR());
  const [confirmar, setConfirmar] = useState("");
  const confirmarFn = useServerFn(confirmTaskResultFn);
  const [nota, setNota] = useState("");
  const [nova, setNova] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const jornadaFn = useServerFn(jornadaHojeFn);
  const jornada = useQuery({ queryKey: ["jornada"], queryFn: () => jornadaFn({}), refetchInterval: 300000 });

  const q = useQuery({
    queryKey: ["tarefas", situacao],
    queryFn: () => myTasks({ data: taskFilterSchema.parse({ situacao }) }),
    refetchInterval: 60_000,
  });

  const filtrando = gestao && q.data?.is_admin;
  const ids = new Set(q.data?.gerenciais);
  const filtrarEquipe = equipe ? filtroEquipe(equipe, hoje) : null;
  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const linhas = (q.data?.rows ?? []).filter(t => {
    if (foco) return t.id === foco;
    if (filtrando) return ids.has(t.id);
    if (filtrarEquipe && !filtrarEquipe(t)) return false;
    if (prazo === "atrasadas" && !(t.status === "pendente" && t.due_date < hoje)) return false;
    if (prazo === "hoje" && !(t.status === "pendente" && t.due_date === hoje)) return false;
    if (prazo === "urgentes" && (!ids.has(t.id) || t.claimed_by || t.assigned_to || t.personal)) return false;
    if (prazo === "livres" && (t.status !== "pendente" || t.claimed_by || t.assigned_to || t.personal)) return false;
    return !termo || [t.title,t.detail,t.claimed_name,t.assigned_name,t.done_by_name,t.iccid,t.msisdn]
      .some(v => v?.toLocaleLowerCase("pt-BR").includes(termo));
  });
  if (situacao === "concluidas") linhas.sort((a,b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
  function verEquipe(r: Recorte) {
    setSituacao(r.metrica === "concluidas" || r.metrica === "noPrazo" ? "concluidas" : "abertas");
    setRecorte(r);
  }

  const urgentes = q.data?.rows.filter(t => ids.has(t.id) && !t.claimed_by && !t.assigned_to && !t.personal).length ?? 0;
  const recarregar = () => {
    qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    qc.invalidateQueries({ queryKey: ["tarefas"] });
    qc.invalidateQueries({ queryKey: ["tarefas-badge"] });
    qc.invalidateQueries({ queryKey: ["dashboard-geral"] });
  };

  const mResultado = useMutation({
    mutationFn: (v: {
      id: string;
      result: "cancelado" | "nao_cancelado" | "reativado";
      activation?: string | undefined;
      note?: string | undefined;
    }) => confirmarFn({ data: v }),
    onSuccess: (r) => {
      saveFeedback.success(
        r.acao === "chip_cancelado"
          ? "Cancelamento confirmado no chip."
          : r.acao === "chip_reativado"
            ? "Linha ativa. Confira o vínculo no sino e avise o solicitante."
            : r.acao === "chip_nao_cancelado"
              ? "Reenvio registrado. Nova conferência em 72 horas úteis."
              : "Tarefa concluída.",
      );
      if (r.acao === "chip_reativado" && concluir?.chipId)
        window.dispatchEvent(new CustomEvent("linha-reativada", { detail: concluir.chipId }));
      setConcluir(null);
      setConfirmar("");
      recarregar();
    },
    onError: (e: Error) => saveFeedback.error(e),
  });

  const mStatus = useMutation({
    mutationFn: (v: { id: string; status: "concluida" | "pendente"; note?: string }) =>
      setStatus({ data: v }),
    onSuccess: () => {
      saveFeedback.success("Situação da tarefa salva.");
      recarregar();
      setConcluir(null);
      setNota("");
      setErro(null);
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  const mClaim = useMutation({
    mutationFn: (id: string) => claim({ data: { id } }),
    onSuccess: (r) => {
      recarregar();
      setErro(null);
      if (r?.anterior) {
        setAviso(`${r.anterior} estava com esta pendência. Agora está com você — o sistema registrou a troca.`);
      }
    },
    onError: (e: Error) => setErro(e.message),
  });

  const mRelease = useMutation({
    mutationFn: (id: string) => release({ data: { id } }),
    onSuccess: () => recarregar(),
    onError: (e: Error) => setErro(e.message),
  });

  const mSync = useMutation({
    mutationFn: () => sync({}),
    onSuccess: () => {
      recarregar();
      setErro(null);
    },
    onError: (e: Error) => setErro(e.message),
  });

  const gerarPendencias = useServerFn(gerarPendenciasFn);
  const mPendencias = useMutation({
    mutationFn: () => gerarPendencias({}),
    onSuccess: (r) => {
      recarregar();
      setErro(null);
      const partes: string[] = [];
      if (r.sem_venda) partes.push(`${r.sem_venda} sem valor de venda`);
      if (r.sem_imei) partes.push(`${r.sem_imei} sem IMEI`);
      if (r.imei_repetido) partes.push(`${r.imei_repetido} IMEI repetido`);
      if (r.prazo_vencido) partes.push(`${r.prazo_vencido} com prazo vencido`);
      if (r.sem_cpf) partes.push(`CPF faltando: ${r.sem_cpf}`);
      const resumo = partes.length ? partes.join(" · ") : "nada pendente";
      const mexidas = [
        r.criadas ? plural(r.criadas, "tarefa nova", "tarefas novas") : "",
        r.fechadas ? `${plural(r.fechadas, "fechada", "fechadas")} por já estar resolvida` : "",
      ]
        .filter(Boolean)
        .join(", ");
      setAviso(`Pendências do sistema: ${resumo}.${mexidas ? " " + mexidas + "." : ""}`);
    },
    onError: (e: Error) => setErro(e.message),
  });

  const c = q.data?.counts;
  const n = (k: string) => (c as unknown as Record<string, number>)?.[k] ?? 0;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Operação"
        titulo="Tarefas do dia"
        descricao="Assuma tarefas livres e acompanhe as suas em “Só comigo”. O quadro registra quem concluiu cada tarefa."
        acoes={
          <>
            <Button variant="outline" onClick={() => mSync.mutate()} disabled={mSync.isPending}>
              {mSync.isPending ? "Gerando…" : "Gerar tarefas de hoje"}
            </Button>
            <Button
              variant="outline"
              onClick={() => mPendencias.mutate()}
              disabled={mPendencias.isPending}
              title="Recalcula as pendências do sistema: valor de venda, IMEI, CPF e prazos"
            >
              <RefreshCw
                className={"mr-1.5 h-4 w-4 " + (mPendencias.isPending ? "animate-spin" : "")}
              />
              {mPendencias.isPending ? "Conferindo…" : "Conferir pendências do sistema"}
            </Button>
            <Button variant="outline" asChild>
              <Link to="/agenda">
                <CalendarClock className="mr-1.5 h-4 w-4" /> Minha agenda
              </Link>
            </Button>
            {q.data?.is_admin && (
              <Button onClick={() => setNova(true)}>
                <Plus className="mr-1.5 h-4 w-4" /> Nova tarefa
              </Button>
            )}
          </>
        }
      />

      {q.data?.is_admin && situacao === "abertas" && !foco && !filtrando && <DisputeTasks />}
      {jornada.data && !jornada.data.pode_gerar_tarefa && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>
            {jornada.data.feriado
              ? "Hoje é feriado: " + jornada.data.feriado + "."
              : jornada.data.dia_util
                ? "Fora do horário de geração (9h às 17h)."
                : "Hoje é " + (jornada.data.dia_util ? "dia útil" : "fim de semana") + "."}
          </strong>{" "}
          As tarefas automáticas nascem no próximo dia útil às 9h. Sua agenda pessoal continua
          funcionando normalmente.
        </div>
      )}

      {jornada.data?.pode_gerar_tarefa && (
        <p className="text-xs text-muted-foreground">
          Expediente: 9h às 13h e 14h às 18h · tarefas geradas até as 17h, para dar tempo de
          resolver no mesmo dia.
        </p>
      )}

      {erro && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {erro}
        </div>
      )}

      {aviso && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border bg-accent/40 p-3 text-sm"
        >
          <span>{aviso}</span>
          <button className="text-xs text-muted-foreground underline" onClick={() => setAviso(null)}>
            fechar
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { k: "pendentes", label: "Na equipe", Icon: Users, cls: "" },
          { k: "sem_dono", label: "Sem dono ainda", Icon: Hand, cls: "text-primary" },
          { k: "comigo", label: "Comigo", Icon: ClipboardList, cls: "" },
          { k: "atrasadas", label: "Atrasadas", Icon: AlertTriangle, cls: "text-destructive" },
          {
            k: "do_sistema",
            label: "Pendências do sistema",
            Icon: Wrench,
            cls: "text-amber-600 dark:text-amber-400",
            filtro: "sistema" as const,
          },
        ].map(({ k, label, Icon, cls, filtro }) => (
          <Card
            key={k}
            className={
              (filtro && situacao === filtro
                ? "ring-2 ring-amber-400 "
                : "") + (filtro ? "cursor-pointer transition hover:border-amber-400/60" : "")
            }
            onClick={filtro ? () => setSituacao(filtro) : undefined}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{label}</span>
                <Icon className={"h-4 w-4 " + (cls || "text-muted-foreground")} />
              </div>
              <div className="mt-2 text-3xl font-bold tabular-nums">
                {q.isPending ? "—" : n(k)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {q.data?.is_admin && situacao === "abertas" && !filtrando && !foco && !equipe && urgentes > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/60 p-3 text-sm">
          <p><strong>{plural(urgentes,"prioridade")}</strong> sem responsável. Inclui atrasadas e tarefas para hoje criadas há pelo menos duas horas.</p>
          <Button size="sm" variant="outline" onClick={()=>{setBusca("");setPrazo("urgentes")}}>Revisar distribuição</Button>
        </div>
      )}
      {q.data?.is_admin && <Produtividade onFilter={verEquipe} />}

      {!foco && !filtrando && (
        <div className="space-y-3">
          {equipe && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm">
            <strong>{equipe.nome} · {metricas[equipe.metrica]}</strong>
            {(equipe.metrica === "concluidas" || equipe.metrica === "noPrazo") &&
              <span>{equipe.dias === 1 ? "Hoje" : "Últimos " + equipe.dias + " dias"}</span>}
            <Button size="sm" variant="outline" onClick={() => setSituacao(situacao)}>Limpar seleção</Button>
          </div>}
          <div className="flex flex-wrap items-center gap-2">
            <Input value={busca} onChange={e => setBusca(e.target.value)} className="max-w-sm"
              placeholder="Tarefa, pessoa, linha ou ICCID" aria-label="Buscar tarefas" />
            {!equipe && situacao !== "concluidas" && (
              <select className="h-10 rounded-md border bg-background px-2 text-sm" aria-label="Prioridade da fila"
                value={prazo} onChange={e => setPrazo(e.target.value)}>
                <option value="todos">Todos os prazos</option>
                <option value="atrasadas">Prazo vencido</option>
                <option value="hoje">Vencem hoje</option>
                {q.data?.is_admin && situacao === "abertas" && <option value="urgentes">Prioritárias sem responsável</option>}
                <option value="livres">Sem responsável</option>
              </select>
            )}
            {(busca || prazo !== "todos") && <Button size="sm" variant="ghost" onClick={() => {setBusca(""); setPrazo("todos");}}>Limpar filtros</Button>}
            {!q.isPending && <span className="text-xs text-muted-foreground">{plural(linhas.length, "tarefa")}</span>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Label className="text-sm text-muted-foreground">Mostrar</Label>
        {foco ? <Button variant="outline" onClick={() => setSituacao("abertas")}>Ver todas abertas</Button> : filtrando ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
            <div className="flex-1 basis-64">
              <strong>Alertas gerenciais ({linhas.length})</strong>
              <p>Todas as vencidas e as de hoje sem responsável criadas há pelo menos duas horas.</p>
            </div>
            <Button variant="outline" onClick={() => setSituacao("abertas")}>Ver todas abertas</Button>
          </div>
        ) : <Select value={situacao} onValueChange={(v) => setSituacao(v as never)}>
          <SelectTrigger className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="abertas">Todas abertas (equipe)</SelectItem>
            <SelectItem value="sistema">Pendências do sistema</SelectItem>
            <SelectItem value="minhas">Só comigo</SelectItem>
            <SelectItem value="concluidas">Concluídas</SelectItem>
            <SelectItem value="todas">Tudo</SelectItem>
          </SelectContent>
        </Select>}
        {!q.isPending && n("concluidas_hoje") > 0 && (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            {plural(n("concluidas_hoje"), "concluída", "concluídas")} hoje pela equipe
          </span>
        )}
      </div>

      {situacao === "sistema" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <Wrench className="h-4 w-4 shrink-0" />
          <span>
            <b>O que falta fazer no sistema.</b> São pendências que o próprio sistema
            encontrou — valor de venda, IMEI, CPF, prazo de ativação. Nenhuma tem dono:
            pegue a que for fazer e ela fica sua até concluir.
          </span>
          <button
            type="button"
            onClick={() => setSituacao("abertas")}
            className="text-amber-800/80 underline-offset-2 hover:underline dark:text-amber-300/80"
          >
            ver todas
          </button>
        </div>
      )}

      {q.isPending ? (
        <Spinner label="Carregando tarefas…" />
      ) : q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar as tarefas.{" "}
          <Button size="sm" variant="outline" onClick={() => q.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : !linhas.length ? (
        <Card>
          <CardContent className="py-14 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-green-600" />
            <p className="font-semibold">
              {!foco && !filtrando && (equipe || busca || prazo !== "todos") ? "Nenhuma tarefa neste filtro" : foco ? "Esta tarefa já saiu da fila de abertas" : filtrando ? "Nenhum alerta gerencial" : situacao === "abertas" ? "Nenhuma tarefa em aberto" : "Nada aqui"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {!foco && !filtrando && (equipe || busca || prazo !== "todos") ? "Altere os filtros para consultar outras tarefas." : foco ? "Consulte o histórico em Concluídas." : filtrando ? "A equipe está sem pendências que exigem atenção da gestão." : situacao === "abertas"
                ? "Use “Gerar tarefas de hoje” para trazer as linhas que precisam de conferência."
                : "Nada por enquanto."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {linhas.map((t) => {
            const tipo = TIPO[t.kind] ?? TIPO["manual"]!;
            // Pendência criada pelo próprio sistema: destaque âmbar na borda
            // para ela não se perder no meio das rotinas da equipe.
            const doSistema = Boolean(t.source_key?.startsWith("sistema:"));
            const atrasada = t.status === "pendente" && t.due_date < hoje;
            return (
              <Card
                key={t.id}
                className={
                  atrasada
                    ? "border-destructive/40"
                    : doSistema
                      ? "border-amber-300/70 dark:border-amber-900/50"
                      : ""
                }
              >
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <span className={"rounded-xl p-2 " + tipo.cor}>
                    <tipo.Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{t.title}</span>
                      <Badge variant="secondary">{tipo.label}</Badge>
                      {t.source_key?.startsWith("sistema:") && (
                        <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-200">
                          <Wrench className="mr-1 h-3 w-3" /> Sistema
                        </Badge>
                      )}
                      {t.status === "pendente" && t.due_date === hoje && <Badge variant="outline" className="text-amber-700">Vence hoje</Badge>}
                      {t.status === "pendente" && !t.claimed_by && t.assigned_name && <Badge variant="outline">Responsável fixo · {t.assigned_name}</Badge>}
                      {atrasada && <Badge variant="destructive">Atrasada</Badge>}
                      {t.status === "concluida" && (
                        <Badge variant="outline" className="border-green-600 text-green-700">
                          Concluída
                        </Badge>
                      )}
                      {t.claimed_by_me && t.status === "pendente" && (
                        <Badge className="bg-primary">Com você</Badge>
                      )}
                    </div>
                    {t.detail && (
                      <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t.carrier_name ? t.carrier_name + " · " : ""}
                      vence {formatLocalDate(t.due_date)}
                      {t.claimed_name && t.status === "pendente"
                        ? " · com " + t.claimed_name
                        : ""}
                      {t.status === "concluida" && t.done_by_name
                        ? " · concluída por " + t.done_by_name
                        : ""}
                      {t.status === "concluida" && t.done_at && " · " + formatDateTimeBR(t.done_at)}
                      {t.done_note ? " · “" + t.done_note + "”" : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {t.status === "pendente" ? (
                      <>
                        {q.data?.is_admin && !t.personal && (!t.assigned_to || t.assigned_to !== t.claimed_by) && (
                          <Button size="sm" variant="outline" onClick={() => setAtribuir(t)}>
                            {t.claimed_by ? "Reatribuir" : "Atribuir"}
                          </Button>
                        )}
                        {t.claimed_by_me ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => mRelease.mutate(t.id)}
                            disabled={mRelease.isPending}
                            title="Deixar para a equipe"
                          >
                            <Undo2 className="mr-1.5 h-4 w-4" /> Devolver
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => mClaim.mutate(t.id)}
                            disabled={mClaim.isPending}
                            title={
                              t.claimed_by && !t.claimed_by_me
                                ? `Está com ${t.claimed_name}. Assumir mesmo assim.`
                                : "Assumir esta pendência"
                            }
                          >
                            <Hand className="mr-1.5 h-4 w-4" />
                            {t.claimed_by && !t.claimed_by_me ? "Assumir de " + (t.claimed_name ?? "") : "Assumir"}
                          </Button>
                        )}
                        <Button size="sm" onClick={() => { setResultado(""); setDataReativ(todayBR()); setConfirmar(""); setConcluir({ id: t.id, title: t.title, chipId: t.chip_id, kind: t.chip_id ? t.kind : "manual" }); }}>
                          <CheckCircle2 className="mr-1.5 h-4 w-4" /> Concluir
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => mStatus.mutate({ id: t.id, status: "pendente" })}
                        disabled={mStatus.isPending}
                      >
                        Reabrir
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {atribuir && q.data?.is_admin && <AtribuirTarefa tarefa={atribuir}
        fechar={() => setAtribuir(null)} atualizar={recarregar} />}
      <Dialog open={!!concluir} onOpenChange={(o) => !o && setConcluir(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Concluir tarefa</DialogTitle>
            <DialogDescription>{concluir?.title}</DialogDescription>
          </DialogHeader>

          {concluir && concluir.kind !== "manual" ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label>{concluir.kind === "conferir_cancelamento" ? "A linha já foi cancelada?" : "O que a operadora confirmou?"}</Label>
                <div className="grid gap-2">
                  {([
                    { v: "cancelado", t: "Linha cancelada", d: "A linha foi cancelada. O chip fica como cancelado." },
                    { v: "nao_cancelado", t: "Reenviar para cancelamento", d: "Reenvie à operadora antes de confirmar. O sistema apenas registra o reenvio e reagenda a conferência em 72 horas úteis." },
                    { v: "reativado", t: "Voltou a funcionar", d: "A linha foi reativada. Informe a data." },
                  ] as const).filter(o => concluir.kind === "conferir_reativacao" ? o.v === "reativado" : concluir.kind === "conferir_cancelamento" ? o.v !== "reativado" : o.v !== "nao_cancelado").map((o) => (
                    <button
                      key={o.v}
                      type="button"
                      onClick={() => setResultado(o.v)}
                      className={
                        "rounded-lg border p-3 text-left text-sm transition " +
                        (resultado === o.v ? "border-primary bg-accent" : "hover:bg-secondary/40")
                      }
                    >
                      <span className="font-semibold">{o.t}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{o.d}</span>
                    </button>
                  ))}
                </div>
              </div>

              {resultado === "reativado" && (
                <div className="space-y-1.5">
                  <Label htmlFor="data-reativ">Data em que voltou a funcionar</Label>
                  <Input
                    id="data-reativ"
                    type="date"
                    value={dataReativ}
                    max={todayBR()}
                    onChange={(e) => setDataReativ(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="nota">O que foi verificado (opcional)</Label>
                <Input
                  id="nota"
                  value={nota}
                  maxLength={400}
                  placeholder="Ex.: confirmado no painel da operadora."
                  onChange={(e) => setNota(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3">
                <Label htmlFor="confirma" className="text-amber-900">
                  Para confirmar, digite CONFIRMAR
                </Label>
                <Input
                  id="confirma"
                  value={confirmar}
                  placeholder="CONFIRMAR"
                  onChange={(e) => setConfirmar(e.target.value.toUpperCase())}
                  className="bg-white"
                />
                <p className="text-xs text-amber-900">
                  A decisão vale na hora e fica registrada no histórico do chip com o seu nome.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="nota">O que foi feito (opcional)</Label>
              <Input
                id="nota"
                value={nota}
                maxLength={400}
                onChange={(e) => setNota(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                O sistema registra seu nome como quem concluiu.
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setConcluir(null)}>
              Cancelar
            </Button>
            {concluir && concluir.kind === "manual" ? (
              <Button
                onClick={() =>
                  concluir && mStatus.mutate({ id: concluir.id, status: "concluida", note: nota })
                }
                disabled={mStatus.isPending}
              >
                {mStatus.isPending ? "Salvando…" : "Concluir"}
              </Button>
            ) : (
              <Button
                onClick={() =>
                  concluir && resultado &&
                  mResultado.mutate({
                    id: concluir.id,
                    result: resultado,
                    activation: resultado === "reativado" ? dataReativ : undefined,
                    note: nota || undefined,
                  })
                }
                disabled={!resultado || mResultado.isPending || confirmar !== "CONFIRMAR"}
              >
                {mResultado.isPending ? "Salvando…" : resultado === "nao_cancelado" ? "Confirmar reenvio" : "Confirmar e concluir"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {q.data?.is_admin && (
        <NovaTarefa
          open={nova}
          onOpenChange={setNova}
          onSaved={(id, title, escolher) => {
            recarregar();
            setNova(false);
            setSituacao("abertas");
            if (escolher) setAtribuir({id,title,claimed_by:null,claimed_name:null,assigned_to:null});
          }}
          saveTask={saveTask}
        />
      )}
    </div>
  );
}

/** Tarefa manual: entra no quadro da equipe, sem dono fixo. */
export function NovaTarefa({
  open,
  onOpenChange,
  saveTask,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  saveTask: ReturnType<typeof useServerFn<typeof saveTaskFn>>;
  onSaved: (id:string, title:string, escolher:boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [vencimento, setVencimento] = useState<string | null>(null);
  const prazo = vencimento ?? todayBR();

  const m = useMutation({
    mutationFn: (_escolher:boolean) =>
      saveTask({
        data: { title, detail: detail || undefined, kind: "manual", due_date: prazo },
      }),
    onSuccess: (id, escolher) => {
      saveFeedback.success("Tarefa criada.");
      setTitle("");
      setDetail("");
      setErro(null);
      setVencimento(null);
      onSaved(id,title,escolher);
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  return (
    <Dialog open={open} onOpenChange={v=>{if(!m.isPending)onOpenChange(v)}}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova tarefa da equipe</DialogTitle>
          <DialogDescription>
            Aparece no quadro de todos. Qualquer colaborador pode assumir e concluir.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="t-title">Tarefa</Label>
            <Input
              id="t-title" disabled={m.isPending}
              value={title}
              placeholder="Ex.: Ligar para a Meta e confirmar os 245 inativos"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-detail">Detalhe (opcional)</Label>
            <Input id="t-detail" disabled={m.isPending} value={detail} onChange={(e) => setDetail(e.target.value)} />
          </div>
          <Label htmlFor="t-prazo">Vencimento</Label>
          <Input id="t-prazo" type="date" value={prazo} disabled={m.isPending} onChange={e=>setVencimento(e.target.value)} />
          <p className="text-xs text-muted-foreground">A fila prioriza os prazos mais próximos. Em “Criar e atribuir”, a tarefa fica livre até a confirmação do responsável.</p>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={m.isPending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="outline" onClick={() => m.mutate(true)} disabled={m.isPending || !prazo || title.trim().length < 3}>Criar e atribuir</Button>
          <Button onClick={() => m.mutate(false)} disabled={m.isPending || !prazo || title.trim().length < 3}>
            {m.isPending ? "Salvando…" : "Criar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AtribuirTarefa({ tarefa, fechar, atualizar }: {
  tarefa: { id: string; title: string; claimed_by: string | null; claimed_name: string | null; assigned_to: string | null };
  fechar: () => void;
  atualizar: () => void;
}) {
  const listar = useServerFn(noticeTargetsFn);
  const salvar = useServerFn(assignTaskFn);
  const [target, escolher] = useState("");
  const pessoas = useQuery({ queryKey: ["destinos-atribuicao"], queryFn: () => listar({}) });
  const ler = useServerFn(myTasksFn);
  const abertas = useQuery({ queryKey:["tarefas", "abertas"], queryFn:()=>ler({data:{situacao:"abertas"}}) });
  const destinos = ordenarDestinos(pessoas.data ?? [], abertas.data?.rows ?? [], todayBR(), tarefa.claimed_by, tarefa.assigned_to);
  const selecionado = destinos.find(p => p.id === target);
  const sugestao = abertas.isSuccess ? destinos[0] : null;
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: tarefa.id, target, expected: tarefa.claimed_by } }),
    onSuccess: r => {
      toast.success(r.push > 0 ? "Tarefa atribuída. Aviso registrado no sino e enviado por push." :
        "Tarefa atribuída. Aviso disponível no sino. Nenhum envio por push confirmado.");
      atualizar();
      fechar();
    },
    onError: (e: Error) => { saveFeedback.error(e); atualizar(); },
  });
  return <Dialog open onOpenChange={v => { if (!v && !m.isPending) fechar(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{tarefa.claimed_by ? "Reatribuir tarefa" : "Atribuir tarefa"}</DialogTitle>
        <DialogDescription>{tarefa.title}</DialogDescription>
      </DialogHeader>
      {tarefa.claimed_name && <p className="text-sm">Responsável atual · {tarefa.claimed_name}</p>}
      {sugestao && <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
        <strong>{tarefa.assigned_to ? "Responsável fixo" : "Sugestão pela menor fila"} · {sugestao.nome}</strong>
        <p>{plural(sugestao.abertas, "aberta")} · {plural(sugestao.atrasadas, "atrasada")} · {sugestao.hoje} para hoje</p>
        <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => escolher(sugestao.id)}>Usar sugestão</Button>
      </div>}
      {pessoas.isSuccess && !destinos.length && <p>Nenhum responsável disponível para esta tarefa.</p>}
      <Label htmlFor="destino-tarefa">Novo responsável</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" id="destino-tarefa"
        value={target} disabled={m.isPending || pessoas.isPending} onChange={e => escolher(e.target.value)}>
        <option value="">Selecione um colaborador</option>
        {destinos.map(p =>
          <option key={p.id} value={p.id}>{p.nome} (@{p.usuario})</option>)}
      </select>
      {pessoas.isError && <p role="alert">Erro ao carregar a equipe. <button onClick={() => void pessoas.refetch()}>Tentar novamente</button></p>}
      {selecionado && abertas.isSuccess && <p className="text-xs">{plural(selecionado.abertas,"tarefa aberta","tarefas abertas")} · {plural(selecionado.atrasadas,"atrasada")}</p>}
      {selecionado && <p className="text-sm">{selecionado.nome} ficará responsável agora e receberá um aviso no sino.
        {selecionado.aparelhos ? " O envio aos aparelhos respeita os dias úteis, das 9h às 18h." : " Sem aparelho registrado."}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={fechar} disabled={m.isPending}>Cancelar</Button>
        <Button disabled={!selecionado || m.isPending} onClick={() => m.mutate()}>
          {m.isPending ? "Atribuindo…" : "Confirmar atribuição"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
