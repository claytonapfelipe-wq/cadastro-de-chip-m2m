import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { installGuide } from "@/lib/install-guide";

declare global {
  interface Window {
    __cbInstall?:
      (Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }) | null;
    __cbInstalled?: boolean;
  }
}

export function BotaoInstalar({ compacto = false }: { compacto?: boolean }) {
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const modes = ["standalone", "minimal-ui", "window-controls-overlay"]
      .map((mode) => window.matchMedia?.("(display-mode: " + mode + ")"))
      .filter(Boolean);
    function sync() {
      const done =
        !!window.__cbInstalled ||
        modes.some((m) => m.matches) ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      setInstalled(done);
      setAvailable(!!window.__cbInstall);
      if (done) setOpen(false);
    }
    sync();
    window.addEventListener("cb-install-change", sync);
    modes.forEach((m) => m.addEventListener?.("change", sync));
    return () => {
      window.removeEventListener("cb-install-change", sync);
      modes.forEach((m) => m.removeEventListener?.("change", sync));
    };
  }, []);
  async function instalar() {
    if (busy) return;
    const event = window.__cbInstall;
    setMessage("");
    if (!event) {
      setOpen(true);
      return;
    }
    window.__cbInstall = null;
    setAvailable(false);
    setBusy(true);
    setOpen(false);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      setMessage("O navegador não abriu a instalação automática. Siga os passos abaixo.");
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }
  if (installed) return null;
  const guide = open
    ? installGuide(
        navigator.userAgent,
        (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData
          ?.platform || navigator.platform,
        navigator.maxTouchPoints,
      )
    : null;
  return (
    <>
      <button
        type="button"
        onClick={instalar}
        disabled={busy}
        title="Instalar o sistema como aplicativo no aparelho"
        aria-label="Instalar o aplicativo"
        className={
          compacto
            ? "rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-accent"
            : "flex items-center gap-1.5 rounded-md border border-primary/30 bg-accent px-2 py-1.5 text-xs font-semibold text-accent-foreground hover:bg-accent/70 sm:px-3"
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        {/* No celular cabe só o ícone: o nome ocupa metade da largura. */}
        <span className={compacto ? "inline" : "hidden sm:inline"}>
          {compacto ? "Instalar" : "Instalar app"}
        </span>
      </button>

      {guide && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {guide.ios ? "Instalar no iPhone ou iPad" : "Instalar Chip Carblock"}
              </DialogTitle>
              <DialogDescription>{guide.device}</DialogDescription>
            </DialogHeader>
            {message && (
              <p role="status" className="text-sm">
                {message}
              </p>
            )}
            {window.self !== window.top ? (
              <p>Abra o sistema em uma aba própria do navegador para instalar.</p>
            ) : window.isSecureContext === false ? (
              <p>Abra o endereço seguro do sistema com HTTPS para instalar.</p>
            ) : (
              <>
                <ol className="list-decimal pl-5 text-sm space-y-3">
                  {guide.steps.map((step) => (
                    <li className="pl-1 marker:text-primary marker:font-bold" key={step}>
                      {step}
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-muted-foreground">
                  Se a opção não aparecer, confira se o app já está instalado ou tente em uma janela
                  comum, fora da navegação privada.
                </p>
              </>
            )}
            <button
              type="button"
              className="rounded-lg bg-primary py-2 text-primary-foreground"
              onClick={available ? instalar : () => setOpen(false)}
            >
              {available ? "Instalar agora" : "Entendi"}
            </button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
