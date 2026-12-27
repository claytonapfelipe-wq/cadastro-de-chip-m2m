import { notificationPreview } from "@/lib/notification-preview";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BellRing, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ativarNotificacoes, suportaNotificacao, tokenGuardado } from "@/lib/notifications";
import { syncReminders } from "@/lib/reminder-sync";

type State = "preview" | "checking" | "prompt" | "ready" | "activate" | "denied" | "unsupported" | "install" | "failed";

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
  prompt: "No aviso do navegador, escolha Permitir. Se a janela não aparecer, procure o sino na barra de endereço.",
  activate:
    "Ative as notificações para acessar o sistema. Você receberá avisos de tarefas e da agenda nos aparelhos autorizados, mesmo com o aplicativo fechado.",
  denied:
    "As notificações estão bloqueadas. O navegador exige que você libere a permissão manualmente.",
  unsupported:
    "Este navegador não oferece as notificações necessárias. Abra o sistema em um navegador atualizado compatível com notificações push.",
  install:
    "No iPhone ou iPad com iOS 16.4 ou superior, abra o site no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início. Abra o aplicativo pelo ícone e ative as notificações.",
  failed:
    "Não foi possível confirmar o registro deste aparelho. Confira a conexão e tente novamente. Se o problema continuar, avise o administrador.",
};

function ComoPermitir() {
  const apple = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalado = window.matchMedia("(display-mode: standalone)").matches;
  const android = /Android/i.test(navigator.userAgent);
  return (
    <div className="space-y-2 rounded-xl bg-muted p-4 text-sm leading-6">
      {apple ? (
        <p>Em <strong>Ajustes → Notificações → Chip Carblock</strong>, ative <strong>Permitir Notificações</strong> e volte ao aplicativo.</p>
      ) : instalado ? (
        <p>Abra as informações do aplicativo <strong>Chip Carblock</strong> e permita as notificações. Se a opção não aparecer, abra <strong>{location.hostname}</strong> no navegador que instalou o app e confira as permissões do site.</p>
      ) : (
        <ol className="list-decimal space-y-2 pl-4">
          <li>Ao lado de <strong>{location.hostname}</strong>, abra os controles do site
            {" "}<SlidersHorizontal className="inline size-4" aria-label="ícone de ajustes" /> ou o cadeado.</li>
          <li>Ative a chave <strong>Notificações</strong> ou escolha <strong>Permitir</strong> nas configurações do site.</li>
          <li>Volte à página. Se o navegador pedir, recarregue a página.</li>
        </ol>
      )}
      {android && <p>Confira também se o Android permite notificações do navegador.</p>}
      {!apple && !instalado && <p>Se escolher <strong>Redefinir permissão</strong>, clique em <strong>Ativar notificações</strong> e selecione <strong>Permitir</strong>.</p>}
    </div>
  );
}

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
  const [ajuda, setAjuda] = useState(false);
  const [bloqueado, setBloqueado] = useState(false);
  const previous = useRef<State>("checking");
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
        previous.current = requirement();
        setState(value);
      };
      const timer = window.setTimeout(() => {
        finish(requirement() === "activate" ? "activate" : "failed");
        if (attempt.current === id) attempt.current++;
      }, 30000);
      try {
        const initial = requirement();
        const newlyGranted = initial === "ready" &&
          (previous.current === "denied" || previous.current === "activate");
        if (initial === "denied" && clicked) setBloqueado(true);
        if (initial !== "ready" && initial !== "activate") return finish(initial);
        if (clicked || newlyGranted) {
          setState("checking");
          // O pedido deve começar no próprio clique, antes de qualquer chamada de rede.
          if (initial === "activate") {
            setState("prompt");
            await Notification.requestPermission();
            if (attempt.current !== id) return;
            setAjuda(requirement() === "activate");
          }
          if (requirement() !== "ready") return finish(requirement());
        } else if (initial !== "ready" || !tokenGuardado()) return finish("activate");
        if (attempt.current !== id) return;
        const account = await syncReminders(userId);
        if (attempt.current !== id) return;
        if (!account) return finish("failed");
        if (!account.push && !clicked && !newlyGranted) return finish("activate");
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

  // O navegador pode mudar a permissão sem devolver o foco para a página.
  useEffect(() => {
    if (state !== "denied" && state !== "activate") return;
    const timer = window.setInterval(() => {
      if (document.hidden || busy.current) return;
      const current = requirement();
      if (current !== previous.current) void verify();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state, verify]);

  useEffect(() => {
    // Só após a hidratação. Não registra aparelhos nem altera preferências no preview.
    if (notificationPreview()) {
      setState("preview");
      return;
    }
    let disposed = false;
    let permission: PermissionStatus | undefined;
    const check = () => {
      if (!document.hidden) void verify();
    };
    const changed = () => {
      if (requirement() !== "ready") {
        attempt.current++;
        busy.current = false;
        previous.current = requirement();
        setState(previous.current);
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

  if (state === "preview") {
    return (
      <>
        <div role="status" className="border-b bg-muted px-4 py-2 text-center text-xs text-muted-foreground">
          <strong>Modo de visualização.</strong> Notificações do aparelho dispensadas.
          {" "}Alterações nos cadastros afetam dados reais.
        </div>
        {children}
      </>
    );
  }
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
        {(state === "denied" || (state === "activate" && ajuda)) && <ComoPermitir />}
        {state === "denied" && bloqueado && (
          <p role="alert" className="text-sm text-destructive">O navegador ainda informa bloqueio. Ative a chave de notificações para continuar.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {state !== "checking" && state !== "prompt" && (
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
