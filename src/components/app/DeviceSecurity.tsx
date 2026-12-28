import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { ShieldCheck, MonitorSmartphone } from "lucide-react";
import { deviceActionFn, devicesFn, presenceFn } from "@/lib/api/devices.functions";
import type { Command, Device } from "@/lib/device";
import { formatDateTimeBR } from "@/lib/datetime";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

const labels: Record<string, string> = {
  request: "Solicitação de autorização",
  pending: "Entrada pendente",
  login: "Entrada autorizada",
  team_browser: "Navegador registrado com PIN do colaborador",
  admin_browser: "Navegador autorizado com PIN administrativo",
  first_admin: "Primeiro navegador administrativo",
  allow: "Autorizado",
  block: "Bloqueado",
  blocked: "Acesso bloqueado",
  remove: "Removido",
  disconnect: "Sessões encerradas",
  pin: "PIN recusado",
  password: "Senha recusada",
  recovery: "Recuperação administrativa",
};
export function DevicePresence({ id }: { id: string }) {
  const pulse = useServerFn(presenceFn);
  const state = useQuery({
    queryKey: ["device-presence", id],
    queryFn: () => pulse(),
    refetchInterval: 45000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });
  useEffect(() => {
    if (state.data?.valid !== false) return;
    const login = () => window.location.replace("/auth?motivo=sessao");
    const timer = window.setTimeout(login, 2500);
    void supabase.auth
      .signOut({ scope: "local" })
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(timer);
        login();
      });
  }, [state.data]);
  if (state.data?.valid === false)
    return (
      <div className="fixed inset-0 z-[9999] grid place-items-center bg-background" role="alert">
        Sessão encerrada. Voltando ao login…
      </div>
    );
  const n = state.data?.pending;
  if (!n) return null;
  return (
    <a
      href="/configuracoes?seguranca=true"
      className="flex items-center justify-center gap-2 bg-amber-100 p-2 text-sm font-semibold text-amber-950"
      role="status"
    >
      <ShieldCheck className="size-4" />
      {n === 1 ? "1 dispositivo aguarda novo login" : n + " dispositivos aguardam novo login"} ·
      Revisar
    </a>
  );
}
export function DeviceSecurity() {
  const list = useServerFn(devicesFn);
  const change = useServerFn(deviceActionFn);
  const query = useQueryClient();
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["device-list", page],
    queryFn: () => list({ data: page }),
    refetchInterval: 30000,
  });
  const action = useMutation({
    mutationFn: (data: Command) => change({ data }),
    onSuccess: () => {
      toast.success("Dispositivo atualizado.");
      void query.invalidateQueries({ queryKey: ["device-list"] });
      void query.invalidateQueries({ queryKey: ["device-presence"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (!q.data)
    return (
      <p role="status">
        {q.isError
          ? "Não foi possível carregar a segurança. Tente novamente."
          : "Consultando dispositivos…"}
      </p>
    );
  const { devices, history } = q.data;
  function button(d: Device, op: Command["op"], text: string) {
    return (
      <Button
        size="sm"
        variant={op === "allow" ? "default" : "outline"}
        disabled={action.isPending}
        onClick={() => {
          if (
            window.confirm(
              text +
                " · " +
                d.name +
                " · " +
                d.label +
                "?\n" +
                (op === "allow"
                  ? "Confirme com a pessoa que ela fez este pedido."
                  : op === "disconnect"
                    ? "O navegador continuará autorizado a entrar novamente."
                    : op === "remove"
                      ? "O próximo login válido registrará o navegador novamente."
                      : "O acesso e as sessões deste navegador serão bloqueados."),
            )
          )
            action.mutate({ op, target: d.id });
        }}
      >
        {text}
      </Button>
    );
  }
  return (
    <section className="space-y-5">
      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Dispositivos por colaborador</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Cada pessoa registra o navegador ao entrar com senha e PIN. O bloqueio vale para o perfil
          identificado pelo cookie.
        </p>
        <p className="mt-2 text-sm">
          {devices.filter((d) => d.state === "pending").length} pendentes ·{" "}
          {devices.filter((d) => d.connected).length} com sessão vista nos últimos 2 minutos
        </p>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        {devices.map((d) => (
          <article
            key={d.id}
            className={
              "min-w-0 rounded-xl border bg-card p-4 " +
              (d.state === "pending" ? "border-amber-500" : "")
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <MonitorSmartphone className="size-5" />
              <h3 className="break-words font-semibold">{d.name}</h3>
              <Badge
                variant={
                  d.state === "allowed"
                    ? "default"
                    : d.state === "blocked"
                      ? "destructive"
                      : "outline"
                }
              >
                {
                  { pending: "Aguardando novo login", blocked: "Bloqueado", allowed: "Autorizado" }[
                    d.state
                  ]
                }
              </Badge>
              {d.current && <Badge variant="secondary">Este navegador</Badge>}
            </div>
            <p className="mt-3 break-all font-medium">{d.label}</p>
            <p className="break-words text-sm">
              {d.meta.agent} · IP {d.meta.ip} {d.meta.place && " · " + d.meta.place}
            </p>
            <p className="text-xs text-muted-foreground">
              Solicitado em {formatDateTimeBR(d.requested)} ·{" "}
              {d.login
                ? "Última entrada em " + formatDateTimeBR(d.login)
                : "Sem entrada autorizada"}
            </p>
            {d.state === "allowed" && (
              <p className="mt-2 text-sm">
                {d.connected ? "Sessão recente" : "Sem atividade recente"} · Sessões registradas{" "}
                {d.sessions}
              </p>
            )}
            {!d.current && (
              <div className="mt-3 flex flex-wrap gap-2">
                {d.state !== "allowed" &&
                  button(d, "allow", d.state === "pending" ? "Autorizar" : "Desbloquear")}
                {d.sessions > 0 && button(d, "disconnect", "Encerrar sessões")}
                {d.state !== "blocked" &&
                  button(d, "block", d.state === "pending" ? "Recusar" : "Bloquear")}
                {button(d, "remove", "Remover")}
              </div>
            )}
          </article>
        ))}
      </div>
      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Histórico de acessos · 90 dias</h2>
        {history.length === 0 && <p>Nenhum evento nesta página.</p>}
        {history.map((h) => (
          <div key={h.id} className="mt-3 break-words border-t pt-2 text-sm">
            <strong>{labels[h.event] ?? h.event}</strong> · {h.full_name} ·{" "}
            {formatDateTimeBR(h.happened_at)}
            <p className="text-muted-foreground">
              {[
                h.label,
                h.meta.agent,
                h.meta.ip,
                h.meta.place,
                h.meta.admin && "Por " + h.meta.admin,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        ))}
        <div className="mt-4 flex items-center justify-between">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </Button>
          Página {page + 1}
          <Button
            variant="outline"
            disabled={history.length < 25}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </Button>
        </div>
      </div>
    </section>
  );
}
