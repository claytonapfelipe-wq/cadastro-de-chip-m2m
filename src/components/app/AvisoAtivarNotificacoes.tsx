import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ativarNotificacoes, suportaNotificacao, tokenGuardado } from "@/lib/notifications";
import { syncReminders } from "@/lib/reminder-sync";

type State = "checking" | "ready" | "activate" | "denied" | "unsupported" | "install" | "failed";

function requirement(): State {
  const apple =
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (
    apple &&
    !(navigator as Navigator & { standalone?: boolean }).standalone &&
    !window.matchMedia("(display-mode: standalone)").matches
  )
    return "install";
  if (!suportaNotificacao() || !("PushManager" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" ? "ready" : "activate";
}

const messages = {
  checking: "Verificando a permissão e o registro deste aparelho…",
  activate:
    "Ative as notificações para acessar o sistema. Você receberá avisos de tarefas e da agenda nos aparelhos autorizados, mesmo com o aplicativo fechado.",
  denied:
    "As notificações estão bloqueadas. Nas permissões deste site, escolha Notificações e selecione Permitir. Confira também as permissões do aplicativo no aparelho.",
  unsupported:
    "Este navegador não oferece as notificações necessárias. Abra o sistema em um navegador atualizado compatível com notificações push.",
  install:
    "No iPhone ou iPad com iOS 16.4 ou superior, abra o site no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início. Abra o aplicativo pelo ícone e ative as notificações.",
  failed:
    "Não foi possível confirmar o registro deste aparelho. Confira a conexão e tente novamente. Se o problema continuar, avise o administrador.",
};

export function AvisoAtivarNotificacoes({
  userId,
  children,
  onExit,
}: {
  userId: string;
  children: ReactNode;
  onExit: () => void;
}) {
  const [state, setState] = useState<State>("checking");
  const attempt = useRef(0);
  const busy = useRef(false);
  const verify = useCallback(
    async (clicked = false) => {
      if (busy.current) return;
      const id = ++attempt.current;
      busy.current = true;
      const finish = (value: State) => {
        if (attempt.current !== id) return;
        busy.current = false;
        setState(value);
      };
      const timer = window.setTimeout(() => {
        finish("failed");
        if (attempt.current === id) attempt.current++;
      }, 30000);
      try {
        const initial = requirement();
        if (initial !== "ready" && initial !== "activate") return finish(initial);
        if (clicked) {
          setState("checking");
          // O pedido deve começar no próprio clique, antes de qualquer chamada de rede.
          if (initial === "activate") await Notification.requestPermission();
          if (requirement() !== "ready") return finish(requirement());
        } else if (initial !== "ready" || !tokenGuardado()) return finish("activate");
        if (attempt.current !== id) return;
        const account = await syncReminders(userId);
        if (attempt.current !== id) return;
        if (!account) return finish("failed");
        if (!account.push && !clicked) return finish("activate");
        if (requirement() !== "ready") return finish(requirement());
        const device = await ativarNotificacoes(false);
        if (attempt.current !== id) return;
        if (!device.token) return finish("failed");
        if (!account.push && !(await syncReminders(userId, { push: true }))?.push)
          return finish("failed");
        finish(requirement());
      } catch {
        const current = requirement();
        finish(current === "ready" ? "failed" : current);
      } finally {
        window.clearTimeout(timer);
      }
    },
    [userId],
  );

  useEffect(() => {
    let disposed = false;
    let permission: PermissionStatus | undefined;
    const check = () => {
      if (document.hidden) return;
      void verify();
    };
    const changed = () => {
      if (requirement() !== "ready") {
        attempt.current++;
        busy.current = false;
        setState(requirement());
      } else check();
    };
    void verify();
    navigator.permissions
      ?.query({ name: "notifications" })
      .then((p) => {
        if (disposed) return;
        permission = p;
        p.addEventListener("change", changed);
      })
      .catch(() => undefined);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 300000);
    return () => {
      disposed = true;
      attempt.current++;
      busy.current = false;
      permission?.removeEventListener("change", changed);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, [verify]);

  if (state === "ready") return <>{children}</>;
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-5">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
          <BellRing aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold">Notificações obrigatórias</h1>
        <p role="status" className="text-sm leading-6 text-muted-foreground">
          {messages[state]}
        </p>
        <div className="flex flex-wrap gap-2">
          {state !== "checking" && (
            <Button onClick={() => void verify(true)}>
              {state === "activate" ? "Ativar notificações" : "Verificar novamente"}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              attempt.current++;
              busy.current = false;
              onExit();
            }}
          >
            Sair
          </Button>
        </div>
      </section>
    </main>
  );
}
