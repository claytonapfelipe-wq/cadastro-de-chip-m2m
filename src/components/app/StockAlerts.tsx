import { MonthlyReview } from "@/components/app/MonthlyReview";
import { chipFilterSchema } from "@/lib/chip-rules";
import { useTeamReminders } from "./TeamReminders";
import { plural } from "@/lib/utils";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Bell,
  Check,
  ListChecks,
  CheckCheck,
  History,
  ArrowRight,
  ClipboardCheck,
} from "lucide-react";
import { toast } from "sonner";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { ackAlertFn, alertsFeedFn, ackStockRequestFn, unackAlertFn } from "@/lib/api/suppliers.functions";
import { ConferenceDialog, type ConferivelChip } from "./ConferenceDialogs";
import { taskBadgeFn } from "@/lib/api/tasks.functions";
import {
  myAdminNoticesFn,
  markAdminNoticeReadFn,
  marcarTodosAvisosFn,
  historicoAvisosFn,
} from "@/lib/api/settings.functions";
import { ALERT_KIND_LABEL, alertCountLabel, groupAlerts, type AppAlert } from "@/lib/supplier-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CartaoAparelho } from "@/components/app/AparelhoNotificacoes";

/**
 * Central de alertas — o sino do topo.
 *
 * Todo alerta do sistema chega aqui, não só o estoque dos fornecedores:
 * estoque baixo, conferência de cancelamento (72h), ativação vencida e
 * reativação solicitada. O banco junta tudo numa lista só (alerts_feed).
 *
 * Cada alerta tem uma chave estável e uma assinatura do estado do momento.
 * Quem clica "Resolvido" grava a assinatura; o alerta fica oculto enquanto ela
 * bater. Se a situação piorar, a assinatura muda e o alerta volta sozinho.
 */
export function useAlerts() {
  const feed = useServerFn(alertsFeedFn);
  const ack = useServerFn(ackAlertFn);
  const unack = useServerFn(unackAlertFn);
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["alerts-feed"],
    queryFn: () => feed(),
    refetchOnMount: "always",
    refetchInterval: 60000,
    staleTime: 20000,
  });

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
  };

  const pedir = useServerFn(ackStockRequestFn);

  const pedidoFeito = useMutation({
    mutationFn: (key: string) => pedir({ data: { alert_key: key, quantity: null, note: null } }),
    onSuccess: (r: { quantity: number; carrier_name: string | null }) => {
      toast.success(`Pedido registrado: ${plural(r.quantity, "linha")} de ${r.carrier_name ?? "chip"}.`);
      recarregar();
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível registrar o pedido."),
  });

  const marcar = useMutation({
    mutationFn: (key: string) => ack({ data: { key } }),
    onSuccess: () => {
      toast.success("Alerta marcado como resolvido.");
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível confirmar."),
  });

  const reabrir = useMutation({
    mutationFn: (key: string) => unack({ data: { key } }),
    onSuccess: () => {
      toast.success("Alerta reaberto.");
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível reabrir."),
  });

  return {
    alerts: q.data?.alerts ?? [],
    acknowledged: q.data?.acknowledged ?? [],
    counts: q.data?.counts,
    isPending: q.isPending,
    isError: q.isError,
    marcar,
    reabrir,
    pedidoFeito,
  };
}

function ItemRow({
  alert: a,
  destacar,
  acked,
  onAck,
  onUnack,
  onPedido,
  onConferir,
  busy,
  onNavigate,
}: {
  alert: AppAlert;
  destacar?: boolean;
  acked?: boolean;
  onAck?: (key: string) => void;
  onUnack?: (key: string) => void;
  onPedido?: (key: string) => void;
  /** Conferência: abre a confirmação do cancelamento em vez de só esconder. */
  onConferir?: (alert: AppAlert) => void;
  busy: boolean;
  onNavigate?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [conferido, setConferido] = useState(false);
  const iccid = String(a.context?.["iccid"] ?? "");
  const ativa = a.context?.["ativa"] === true;
  const vinculada = a.context?.["vinculada"] === true;
  const mensagem = "Olá! A linha " + (a.context?.["msisdn"] || "com ICCID " + iccid) + " foi reativada e já está ativa. Por favor, teste o serviço e nos avise caso precise de ajuda.";
  const critico = a.severity === "critico";
  return (
    <li className={`rounded-md border p-2 ${critico ? "border-destructive/40" : ""}`}>
      <div className="flex items-start gap-2">
        <AlertTriangle
          className={`mt-0.5 h-4 w-4 shrink-0 ${
            critico ? "text-destructive" : "text-amber-500"
          }`}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug">{a.title}</p>
          {a.detail && <p className="text-xs text-muted-foreground">{a.detail}</p>}
          {acked && a.acknowledged_by_name && (
            <p className="text-[11px] text-muted-foreground">
              Resolvido por {a.acknowledged_by_name}
              {a.acknowledged_at ? ` em ${formatDateTimeBR(a.acknowledged_at)}` : ""}
            </p>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {acked ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => onUnack?.(a.key)}
            title="O alerta volta a aparecer"
          >
            Reabrir
          </Button>
        ) : a.kind === "reativacao" && !ativa ? (
          <Button size="sm" asChild>
            <Link to="/reativacao" search={{ iccid }} onClick={onNavigate}>Abrir</Link>
          </Button>
        ) : !expanded && !destacar ? (
          <Button size="sm" disabled={busy} onClick={() =>
            a.kind === "conferencia" ? onConferir?.(a) : setExpanded(true)
          }>
            <ClipboardCheck className="mr-1 h-4 w-4" /> Abrir
          </Button>
        ) : a.kind === "reativacao" ? (
          <div className="grid w-full min-w-0 gap-2 text-sm">
            <p>Confira se o vínculo corresponde a quem pediu a reativação. Corrija o cadastro antes de avisar.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link to="/chips" search={chipFilterSchema.parse({q:iccid})} onClick={onNavigate}>Vincular cliente</Link>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link to="/revendedores" onClick={onNavigate}>Revendedores</Link>
              </Button>
            </div>
            {vinculada && <>
              <p className="rounded-md bg-muted p-2">{mensagem}</p>
              <Button size="sm" variant="outline" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(mensagem);
                  toast.success("Mensagem copiada. Envie ao solicitante.");
                } catch { toast.error("Selecione e copie o texto manualmente."); }
              }}>Copiar mensagem</Button>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={conferido} onChange={e => setConferido(e.target.checked)} />
                Conferi o vínculo e já avisei o solicitante.
              </label>
              <Button size="sm" disabled={!conferido || busy} onClick={() => onAck?.(a.key)}>Registrar aviso</Button>
            </>}
          </div>
        ) : a.kind === "estoque" ? (
          <>
            <Button
              size="sm"
              className="h-7 text-xs"
              disabled={busy}
              onClick={() => onPedido?.(a.key)}
              title="Sai do sino de todos e volta em 2 horas se continuar baixo"
            >
              <Check className="mr-1 h-3 w-3" />
              Pedido feito
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              disabled={busy}
              onClick={() => onAck?.(a.key)}
              title="Some do sino sem registrar um pedido"
            >
              Só resolvido
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => onAck?.(a.key)}
          >
            <Check className="mr-1 h-3 w-3" />
            Resolvido
          </Button>
        )}
        {a.kind !== "reativacao" && (expanded || acked) && <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
          <Link to={a.href as never} search={{} as never} onClick={onNavigate}>
            Ver detalhes
          </Link>
        </Button>}
      </div>
    </li>
  );
}

/** Quantas tarefas do dia estão abertas para o usuário logado. */
export function useTaskBadge(userId: string) {
  const badge = useServerFn(taskBadgeFn);
  return useQuery({
    queryKey: ["tarefas-badge", userId],
    queryFn: () => badge(),
    refetchInterval: 60000,
    staleTime: 20000,
  });
}

/**
 * Avisos que o administrador mandou pelo painel de teste.
 *
 * É o canal "sistema (web)" do aviso: aparece no sino para quem estiver
 * dentro do sistema, independente de o celular estar configurado.
 */
export function useAvisosDoAdmin() {
  const listar = useServerFn(myAdminNoticesFn);
  const marcar = useServerFn(markAdminNoticeReadFn);
  const marcarTodos = useServerFn(marcarTodosAvisosFn);
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["avisos-admin"],
    queryFn: () => listar(),
    refetchInterval: 60000,
    staleTime: 20000,
  });

  // Qualquer mudança de leitura afeta a lista pendente e o histórico.
  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: ["avisos-admin"] });
    void qc.invalidateQueries({ queryKey: ["avisos-historico"] });
  };

  const lido = useMutation({
    mutationFn: (id: string) => marcar({ data: { id } }),
    onSuccess: atualizar,
    onError: () => toast.error("Não foi possível marcar como lido."),
  });

  const limparTudo = useMutation({
    mutationFn: () => marcarTodos({}),
    onSuccess: (r) => {
      atualizar();
      toast.success(
        r.marcados > 0
          ? `${plural(r.marcados, "aviso foi", "avisos foram")} para o histórico.`
          : "Não havia nada por ler.",
      );
    },
    onError: () => toast.error("Não foi possível limpar os avisos."),
  });

  /** Abrir o aviso limpa ele do sino e manda para o histórico. */
  async function abrir(id: string) {
    try {
      await marcar({ data: { id } });
      atualizar();
    } catch {
      /* se falhar na marcação, o aviso continua lá: nada se perde */
    }
  }

  return { avisos: q.data ?? [], lido, limparTudo, abrir };
}

/** Histórico: o que já foi lido, com a data de leitura. */
export function useHistoricoAvisos(habilitado: boolean) {
  const listar = useServerFn(historicoAvisosFn);
  return useQuery({
    queryKey: ["avisos-historico"],
    queryFn: () => listar(),
    enabled: habilitado,
    staleTime: 15000,
  });
}

/** Sino do cabeçalho: contador de alertas ativos e a lista ao abrir. */
export function StockAlertBell({ userId }: { userId: string }) {
  const teamReminders = useTeamReminders(userId);
  const [open, setOpen] = useState(false);
  const { alerts, acknowledged, isPending, marcar, reabrir, pedidoFeito } = useAlerts();
  const qc = useQueryClient();
  const tarefas = useTaskBadge(userId);
  const [reativada, setReativada] = useState("");
  useEffect(() => {
    function revisar(e: Event) {
      setReativada((e as CustomEvent<string>).detail);
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
      setOpen(true);
    }
    window.addEventListener("linha-reativada", revisar);
    return () => window.removeEventListener("linha-reativada", revisar);
  }, [qc]);
  useEffect(() => {
    if (!open) setReativada("");
  }, [open]);
  const { avisos, abrir, limparTudo } = useAvisosDoAdmin();
  const [verHistorico, setVerHistorico] = useState(false);
  const historico = useHistoricoAvisos(open && verHistorico);
  // Conferência pedida pelo sino: abre o MESMO diálogo da aba de conferências
  const [conferindo, setConferindo] = useState<ConferivelChip | null>(null);
  const navigate = useNavigate();

  // Com o painel aberto no celular, o fundo não rola.
  useEffect(() => {
    if (!open) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = anterior;
    };
  }, [open]);

  if (isPending) return null;

  const conferencias = new Set(tarefas.data?.conferencias);
  const reativacoes = new Set(tarefas.data?.reativacoes);
  const outrosAlertas = alerts.filter(a => {
    const id = String(a.context?.["chip_id"]);
    if (a.kind === "conferencia") return !conferencias.has(id);
    return a.kind !== "reativacao" || a.context?.["ativa"] || !reativacoes.has(id);
  });
  const total = outrosAlertas.length + (tarefas.data?.pendentes ?? 0) + avisos.length;
  const destaque = reativada && alerts.find(a => a.context?.["ativa"] && a.context?.["chip_id"] === reativada);
  const grupos = groupAlerts(alerts.filter(a => a !== destaque));
  const busy = marcar.isPending || reabrir.isPending || pedidoFeito.isPending;

  const conferirDa = (a: AppAlert) => {
    const ctx = a.context;
    if (typeof ctx?.["chip_id"] !== "string" || typeof ctx["iccid"] !== "string" ||
        typeof ctx["revision"] !== "number") {
      toast.error("Dados da linha incompletos. Atualize a página.");
      return;
    }
    setOpen(false);
    setConferindo({
      id: ctx["chip_id"], iccid: ctx["iccid"], revision: ctx["revision"],
      msisdn: typeof ctx["msisdn"] === "string" ? ctx["msisdn"] : null,
      carrier_name: typeof ctx["carrier_name"] === "string" ? ctx["carrier_name"] : null,
      deadline: a.when ?? null,
    });
  };

  return (
    <div className="relative">
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Central de alertas: ${alertCountLabel(total)}`}
        title={`Central de alertas: ${alertCountLabel(total)}`}
        className="relative"
      >
        <Bell className="h-4 w-4" />
        {total > 0 && (
          <Badge
            variant="destructive"
            className="ml-1.5 h-5 min-w-5 justify-center px-1 tabular-nums"
          >
            {total}
          </Badge>
        )}
      </Button>

      {open && createPortal(
        <>
          {/* No celular, o painel toma a tela toda: antes ele abria pequeno,
              ancorado no sino, e só metade cabia.
              Vai por portal porque o cabeçalho tem desfoque de fundo, e isso
              prendia o "fixed" ao cabeçalho em vez de à tela.
              O fundo escurecido também vale no computador: é ele que recebe o
              clique fora do painel (ver o handler abaixo). */}
          <div
            className="fixed inset-0 z-[45] bg-black/20 sm:bg-transparent"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          {/* O painel é SEMPRE `fixed` e posicionado por conta própria.
              Antes ele era `sm:absolute sm:right-0 sm:top-full`: fora do
              fluxo do cabeçalho, o `top-100%` media contra um pai de altura
              zero e o painel caía 633px abaixo do topo da tela — abria, mas
              fora da vista. Medido no navegador antes e depois da correção. */}
          <div
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88vh] w-full flex-col rounded-t-2xl border bg-card p-4 shadow-2xl sm:inset-auto sm:right-4 sm:top-[4.25rem] sm:max-h-[80vh] sm:w-[min(26rem,calc(100vw-2rem))] sm:rounded-lg sm:p-3"
            role="dialog"
            aria-modal="true"
            aria-label="Central de alertas"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Central de alertas</p>
                <p className="text-xs text-muted-foreground">{alertCountLabel(total)}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)} className="shrink-0">
                Fechar
              </Button>
            </div>

          {total === 0 && acknowledged.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nenhum alerta no momento.
            </p>
          )}

          {avisos.length > 0 && (
            <div className="mb-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Avisos ({avisos.length})
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => limparTudo.mutate()}
                  disabled={limparTudo.isPending}
                  title="Manda todos para o histórico e zera o contador"
                >
                  <CheckCheck className="mr-1 h-3.5 w-3.5" /> Limpar tudo
                </Button>
              </div>
              {avisos.map((a) => (
                  <div key={a.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={async () => {
                        // Abrir já limpa do sino; o aviso vai para o histórico.
                        await abrir(a.id);
                        setOpen(false);
                        if (a.href && a.href !== "/painel") window.location.assign(a.href);
                        else void navigate({ to: "/painel" });
                      }}
                      className="w-full rounded-lg border border-primary/40 bg-accent/60 p-2 text-left text-sm hover:bg-accent"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium">{a.title}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{a.body}</p>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {a.de ? "de " + a.de + " · " : ""}
                            {formatDateTimeBR(a.created_at)}
                          </p>
                        </div>
                        <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      </div>
                    </button>
                    <MonthlyReview notice={a.id} />
                  </div>
                ))}
            </div>
          )}

          {teamReminders}
          {!!tarefas.data?.gerenciais && (
            <button
              className="mb-2 flex w-full items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-left text-sm"
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/tarefas", search: { gestao: true } });
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
              <span className="flex-1">
                <strong className="block">Atenção da gestão</strong>
                {plural(tarefas.data.gerenciais, "tarefa")} em atraso ou sem responsável
              </span>
              <span className="font-semibold text-primary">Abrir</span>
            </button>
          )}
          {(tarefas.data?.pendentes ?? 0) > 0 && (
            <button
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/tarefas" });
              }}
              className="mb-2 flex w-full items-center gap-2 rounded-lg border bg-accent/40 p-2 text-left text-sm hover:bg-accent"
            >
              <ListChecks className="h-4 w-4 shrink-0 text-primary" />
              <span className="flex-1">
                <span className="font-medium">
                  {plural(tarefas.data?.pendentes, "tarefa")} da equipe em aberto
                </span>
                {(tarefas.data?.sem_dono ?? 0) > 0 && (
                  <span className="block text-xs text-primary">
                    {tarefas.data?.sem_dono} sem dono — qualquer um pode assumir
                  </span>
                )}
                {(tarefas.data?.atrasadas ?? 0) > 0 && (
                  <span className="block text-xs text-destructive">
                    {plural(tarefas.data?.atrasadas, "atrasada")}
                  </span>
                )}
              </span>
              <span className="font-semibold text-primary">Abrir</span>
            </button>
          )}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
            {destaque && <ul><ItemRow key={destaque.key} destacar alert={destaque} busy={busy}
              onAck={k => marcar.mutate(k)} onNavigate={() => setOpen(false)} /></ul>}
            {grupos.map((g) => (
              <div key={g.kind}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {ALERT_KIND_LABEL[g.kind]} ({g.items.length})
                </p>
                <ul className="space-y-2">
                  {g.items.map((a) => (
                    <ItemRow
                      key={a.key}
                      alert={a}
                      busy={busy}
                      onAck={(k) => marcar.mutate(k)}
                      onPedido={(k) => pedidoFeito.mutate(k)}
                      onConferir={conferirDa}
                      onNavigate={() => setOpen(false)}
                    />
                  ))}
                </ul>
              </div>
            ))}

            {acknowledged.length > 0 && (
              <div className="border-t pt-2">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Confirmados ({acknowledged.length})
                </p>
                <ul className="space-y-2">
                  {acknowledged.map((a) => (
                    <ItemRow
                      key={a.key}
                      alert={a}
                      acked
                      busy={busy}
                      onUnack={(k) => reabrir.mutate(k)}
                      onNavigate={() => setOpen(false)}
                    />
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Notificações deste aparelho: aqui é o lugar que TODO mundo vê,
              inclusive o colaborador — que não abre Configurações. */}
          <div className="mt-3 border-t pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Notificações deste aparelho
            </p>
            <CartaoAparelho compacto />
          </div>

          <div className="mt-3 border-t pt-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-between"
              onClick={() => setVerHistorico((v) => !v)}
            >
              <span className="flex items-center gap-1.5">
                <History className="h-4 w-4" /> Histórico de avisos
              </span>
              <span className="text-xs text-muted-foreground">
                {verHistorico ? "ocultar" : "ver"}
              </span>
            </Button>

            {verHistorico && (
              <div className="mt-1 max-h-56 space-y-1 overflow-y-auto overscroll-contain">
                {historico.isPending ? (
                  <p className="py-2 text-center text-xs text-muted-foreground">Carregando…</p>
                ) : !(historico.data ?? []).length ? (
                  <p className="py-2 text-center text-xs text-muted-foreground">
                    Nada no histórico ainda. O que você abrir ou limpar aparece aqui.
                  </p>
                ) : (
                  (historico.data ?? []).map((h) => (
                    <div key={h.id} className="rounded-lg border p-2 text-xs">
                      <p className="font-medium">{h.title}</p>
                      <p className="mt-0.5 text-muted-foreground">{h.body}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {h.de ? "de " + h.de + " · " : ""}
                        recebido {formatDateTimeBR(h.created_at)}
                        {h.read_at ? " · lido " + formatDateTimeBR(h.read_at) : ""}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-full shrink-0"
            onClick={() => {
              setOpen(false);
              void navigate({ to: "/painel" });
            }}
          >
            Ver dashboard
          </Button>
          </div>
        </>,
        document.body,
      )}

      {/* Confirmar a conferência sem sair do sino: é o que fecha a linha. */}
      {conferindo && (
        <ConferenceDialog
          fromBell chip={conferindo}
          onClose={() => setConferindo(null)}
          onSaved={(result) => {
            setConferindo(null);
            atualizarIndicadoresDeChips(qc);
            toast.success(result === "nao_cancelado" ? "Reenvio registrado. Nova conferência em 72 horas úteis." : "Cancelamento confirmado.");
          }}
        />
      )}
    </div>
  );
}
