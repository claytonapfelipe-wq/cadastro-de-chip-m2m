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
} from "lucide-react";
import { myTasksFn, setTaskStatusFn, syncTasksFn, saveTaskFn, taskFilterSchema } from "@/lib/api/tasks.functions";
import { teamFn } from "@/lib/api/tasks.functions";
import { Spinner } from "@/components/app/Loading";
import { Card, CardContent } from "@/components/ui/card";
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

export const Route = createFileRoute("/_authenticated/tarefas")({
  head: () => ({
    meta: [
      { title: "Tarefas do dia | CarBlock" },
      { name: "description", content: "Tarefas diárias de conferência de linhas M2M." },
    ],
  }),
  component: Tarefas,
});

const TIPO: Record<string, { label: string; Icon: typeof PhoneCall; cor: string }> = {
  conferir_cancelamento: {
    label: "Cancelamento",
    Icon: PhoneCall,
    cor: "status-em_cancelamento",
  },
  conferir_ativacao: { label: "Ativação", Icon: Power, cor: "status-ativo" },
  conferir_reativacao: { label: "Reativação", Icon: RotateCcw, cor: "status-reativacao" },
  manual: { label: "Tarefa", Icon: ListChecks, cor: "status-aguardando_ativacao" },
};

export function Tarefas() {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const qc = useQueryClient();
  const myTasks = useServerFn(myTasksFn);
  const setStatus = useServerFn(setTaskStatusFn);
  const sync = useServerFn(syncTasksFn);
  const saveTask = useServerFn(saveTaskFn);

  const [situacao, setSituacao] = useState<"abertas" | "concluidas" | "todas">("abertas");
  const [concluir, setConcluir] = useState<{ id: string; title: string } | null>(null);
  const [nota, setNota] = useState("");
  const [nova, setNova] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["tarefas", situacao],
    queryFn: () => myTasks({ data: taskFilterSchema.parse({ situacao }) }),
    refetchInterval: 60_000,
  });

  const mStatus = useMutation({
    mutationFn: (v: { id: string; status: "concluida" | "pendente"; note?: string }) =>
      setStatus({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["tarefas-badge"] });
      setConcluir(null);
      setNota("");
    },
    onError: (e: Error) => setErro(e.message),
  });

  const mSync = useMutation({
    mutationFn: () => sync({}),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["tarefas-badge"] });
      if (!r.criadas) setErro(null);
    },
    onError: (e: Error) => setErro(e.message),
  });

  const c = q.data?.counts;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Operação
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Tarefas do dia</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            O que precisa ser conferido hoje: cancelamentos, ativações e reativações.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => mSync.mutate()} disabled={mSync.isPending}>
            {mSync.isPending ? "Gerando…" : "Gerar tarefas de hoje"}
          </Button>
          {q.data?.is_admin && (
            <Button onClick={() => setNova(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Nova tarefa
            </Button>
          )}
        </div>
      </div>

      {erro && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {erro}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { k: "pendentes", label: "Pendentes", Icon: ClipboardList, cls: "" },
          { k: "hoje", label: "Para hoje", Icon: Clock, cls: "text-primary" },
          { k: "atrasadas", label: "Atrasadas", Icon: AlertTriangle, cls: "text-destructive" },
          { k: "concluidas_hoje", label: "Concluídas hoje", Icon: CheckCircle2, cls: "text-green-600" },
        ].map(({ k, label, Icon, cls }) => (
          <Card key={k}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{label}</span>
                <Icon className={"h-4 w-4 " + (cls || "text-muted-foreground")} />
              </div>
              <div className="mt-2 text-3xl font-bold tabular-nums">
                {q.isPending ? "—" : ((c as never as Record<string, number>)?.[k] ?? 0)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <Label className="text-sm text-muted-foreground">Mostrar</Label>
        <Select value={situacao} onValueChange={(v) => setSituacao(v as never)}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="abertas">Abertas</SelectItem>
            <SelectItem value="concluidas">Concluídas</SelectItem>
            <SelectItem value="todas">Todas</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {q.isPending ? (
        <Spinner label="Carregando tarefas…" />
      ) : q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar as tarefas.{" "}
          <Button size="sm" variant="outline" onClick={() => q.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : !q.data.rows.length ? (
        <Card>
          <CardContent className="py-14 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-green-600" />
            <p className="font-semibold">Nenhuma tarefa {situacao === "abertas" ? "aberta" : "aqui"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {situacao === "abertas"
                ? "Use “Gerar tarefas de hoje” para trazer as linhas que precisam de conferência."
                : "Nada por enquanto."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {q.data.rows.map((t) => {
            const tipo = TIPO[t.kind] ?? TIPO["manual"]!;
            const atrasada = t.status === "pendente" && t.due_date < hoje;
            return (
              <Card key={t.id} className={atrasada ? "border-destructive/40" : ""}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <span className={"rounded-xl p-2 " + tipo.cor}>
                    <tipo.Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{t.title}</span>
                      <Badge variant="secondary">{tipo.label}</Badge>
                      {atrasada && <Badge variant="destructive">Atrasada</Badge>}
                      {t.status === "concluida" && (
                        <Badge variant="outline" className="border-green-600 text-green-700">
                          Concluída
                        </Badge>
                      )}
                    </div>
                    {t.detail && (
                      <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t.carrier_name ? t.carrier_name + " · " : ""}
                      vence {formatLocalDate(t.due_date)}
                      {t.assigned_name ? " · " + t.assigned_name : ""}
                      {t.done_note ? " · “" + t.done_note + "”" : ""}
                    </p>
                  </div>
                  {t.status === "pendente" ? (
                    <Button size="sm" onClick={() => setConcluir({ id: t.id, title: t.title })}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Concluir
                    </Button>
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
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* concluir com observação */}
      <Dialog open={!!concluir} onOpenChange={(o) => !o && setConcluir(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Concluir tarefa</DialogTitle>
            <DialogDescription>{concluir?.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="nota">O que foi verificado (opcional)</Label>
            <Input
              id="nota"
              value={nota}
              maxLength={400}
              placeholder="Ex.: confirmado com a operadora, linha cancelada."
              onChange={(e) => setNota(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConcluir(null)}>
              Cancelar
            </Button>
            <Button
              onClick={() =>
                concluir && mStatus.mutate({ id: concluir.id, status: "concluida", note: nota })
              }
              disabled={mStatus.isPending}
            >
              {mStatus.isPending ? "Salvando…" : "Concluir"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {q.data?.is_admin && <NovaTarefa open={nova} onOpenChange={setNova} onSaved={() => {
        qc.invalidateQueries({ queryKey: ["tarefas"] });
        setNova(false);
      }} saveTask={saveTask} />}
    </div>
  );
}

export function NovaTarefa({
  open,
  onOpenChange,
  saveTask,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  saveTask: ReturnType<typeof useServerFn<typeof saveTaskFn>>;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const equipe = useServerFn(teamFn);
  const t = useQuery({ queryKey: ["equipe"], queryFn: () => equipe({}), enabled: open });

  const m = useMutation({
    mutationFn: () =>
      saveTask({
        data: {
          title,
          detail: detail || undefined,
          kind: "manual",
          assigned_to: responsavel,
          due_date: hoje,
        },
      }),
    onSuccess: () => {
      setTitle("");
      setDetail("");
      setErro(null);
      onSaved();
    },
    onError: (e: Error) => setErro(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova tarefa</DialogTitle>
          <DialogDescription>Ela aparece no painel de quem for responsável.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="t-title">Tarefa</Label>
            <Input
              id="t-title"
              value={title}
              placeholder="Ex.: Ligar para a Meta e confirmar os 245 inativos"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Responsável</Label>
            <Select value={responsavel} onValueChange={setResponsavel}>
              <SelectTrigger>
                <SelectValue placeholder="Escolha quem vai fazer" />
              </SelectTrigger>
              <SelectContent>
                {(t.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name} @{p.username}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-detail">Detalhe (opcional)</Label>
            <Input id="t-detail" value={detail} onChange={(e) => setDetail(e.target.value)} />
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => m.mutate()} disabled={m.isPending || title.trim().length < 3 || !responsavel}>
            {m.isPending ? "Salvando…" : "Criar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
