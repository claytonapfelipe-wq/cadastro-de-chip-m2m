import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Bell, Check, ListChecks } from "lucide-react";
import { toast } from "sonner";
import { ackAlertFn, alertsFeedFn, unackAlertFn } from "@/lib/api/suppliers.functions";
import { taskBadgeFn } from "@/lib/api/tasks.functions";
import { myAdminNoticesFn, markAdminNoticeReadFn } from "@/lib/api/settings.functions";
import { ALERT_KIND_LABEL, alertCountLabel, groupAlerts, type AppAlert } from "@/lib/supplier-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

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
  };
}

function ItemRow({
  alert: a,
  acked,
  onAck,
  onUnack,
  busy,
  onNavigate,
}: {
  alert: AppAlert;
  acked?: boolean;
  onAck?: (key: string) => void;
  onUnack?: (key: string) => void;
  busy: boolean;
  onNavigate?: () => void;
}) {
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
        <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
          <Link to={a.href as never} search={{} as never} onClick={onNavigate}>
            Abrir
          </Link>
        </Button>
      </div>
    </li>
  );
}

/** Quantas tarefas do dia estão abertas para o usuário logado. */
export function useTaskBadge() {
  const badge = useServerFn(taskBadgeFn);
  return useQuery({
    queryKey: ["tarefas-badge"],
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
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["avisos-admin"],
    queryFn: () => listar(),
    refetchInterval: 60000,
    staleTime: 20000,
  });

  const lido = useMutation({
    mutationFn: (id: string) => marcar({ data: { id } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["avisos-admin"] });
    },
    onError: () => toast.error("Não foi possível marcar como lido."),
  });

  return { avisos: q.data ?? [], lido };
}

/** Sino do cabeçalho: contador de alertas ativos e a lista ao abrir. */
export function StockAlertBell() {
  const [open, setOpen] = useState(false);
  const { alerts, acknowledged, isPending, marcar, reabrir } = useAlerts();
  const tarefas = useTaskBadge();
  const { avisos, lido } = useAvisosDoAdmin();
  const navigate = useNavigate();

  if (isPending) return null;

  const total = alerts.length + (tarefas.data?.pendentes ?? 0) + avisos.length;
  const grupos = groupAlerts(alerts);
  const busy = marcar.isPending || reabrir.isPending;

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

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-lg border bg-card p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Central de alertas</p>
              <p className="text-xs text-muted-foreground">{alertCountLabel(total)}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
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
              {avisos.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg border border-primary/40 bg-accent/60 p-2 text-sm"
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
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => lido.mutate(a.id)}
                      disabled={lido.isPending}
                      title="Marcar como lido"
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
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
                  {tarefas.data?.pendentes} tarefa(s) da equipe em aberto
                </span>
                {(tarefas.data?.sem_dono ?? 0) > 0 && (
                  <span className="block text-xs text-primary">
                    {tarefas.data?.sem_dono} ainda sem dono — qualquer um pode assumir
                  </span>
                )}
                {(tarefas.data?.atrasadas ?? 0) > 0 && (
                  <span className="block text-xs text-destructive">
                    {tarefas.data?.atrasadas} atrasada(s)
                  </span>
                )}
              </span>
            </button>
          )}

          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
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

          <Button
            variant="outline"
            size="sm"
            className="mt-3 w-full"
            onClick={() => {
              setOpen(false);
              void navigate({ to: "/painel" });
            }}
          >
            Ver dashboard
          </Button>
        </div>
      )}
    </div>
  );
}

/** Faixa do Dashboard: o mesmo feed, só o que ainda não foi confirmado. */
export function StockAlerts() {
  const { alerts, isPending, marcar } = useAlerts();
  if (isPending || alerts.length === 0) return null;

  const criticos = alerts.filter((a) => a.severity === "critico").length;

  return (
    <Alert variant="destructive" role="status" aria-live="polite">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>
        {alerts.length === 1 ? "1 alerta pendente" : `${alerts.length} alertas pendentes`}
        {criticos > 0 ? ` · ${criticos} crítico(s)` : ""}
      </AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {alerts.slice(0, 5).map((a) => (
            <li key={a.key} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">
                <span className="font-medium">{a.title}</span>
                {a.detail && <span className="ml-1 text-xs opacity-80">{a.detail}</span>}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={marcar.isPending}
                onClick={() => marcar.mutate(a.key)}
              >
                <Check className="mr-1 h-3 w-3" />
                Resolvido
              </Button>
            </li>
          ))}
        </ul>
        {alerts.length > 5 && (
          <p className="mt-1 text-xs opacity-80">e mais {alerts.length - 5} no sino do topo.</p>
        )}
      </AlertDescription>
    </Alert>
  );
}
