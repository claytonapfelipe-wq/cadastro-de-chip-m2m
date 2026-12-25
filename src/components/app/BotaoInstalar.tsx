import { useEffect, useState } from "react";
import { Download, Monitor, Share, SquarePlus, X, Smartphone } from "lucide-react";

/**
 * Botão "Instalar app".
 *
 * Por que existe: no Android e no computador o navegador mostra sozinho um
 * aviso de instalar, mas ele é discreto e pode não aparecer — e no iPhone ele
 * NUNCA aparece, porque a Apple não permite. Quem usa iPhone precisa saber
 * onde fica: botão Compartilhar › Adicionar à Tela de Início. Sem alguém
 * dizendo isso, ninguém instala.
 *
 * O componente:
 *  - no Android/desktop: chama o convite oficial do navegador (beforeinstallprompt)
 *  - no iPhone/iPad: mostra o desenho do botão Compartilhar e o passo a passo
 *  - some quando o app já está instalado (aberto em tela cheia)
 */

type ConviteInstalar = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function ehIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const ipadOS = navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1;
  return (/iPad|iPhone|iPod/.test(ua) && !("MSStream" in window)) || ipadOS;
}

function jaInstalado(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function BotaoInstalar({ compacto = false }: { compacto?: boolean }) {
  const [convite, setConvite] = useState<ConviteInstalar | null>(null);
  const [instalado, setInstalado] = useState(jaInstalado);
  const [aberto, setAberto] = useState(false);
  const [ios] = useState(ehIOS);

  useEffect(() => {
    function aoPoderInstalar(e: Event) {
      // Guarda o convite do navegador para disparar no clique do nosso botão.
      e.preventDefault();
      setConvite(e as ConviteInstalar);
    }
    function aoInstalar() {
      setInstalado(true);
      setAberto(false);
      setConvite(null);
    }
    window.addEventListener("beforeinstallprompt", aoPoderInstalar);
    window.addEventListener("appinstalled", aoInstalar);
    const mq = window.matchMedia("(display-mode: standalone)");
    const aoTrocar = () => setInstalado(jaInstalado());
    mq.addEventListener?.("change", aoTrocar);
    return () => {
      window.removeEventListener("beforeinstallprompt", aoPoderInstalar);
      window.removeEventListener("appinstalled", aoInstalar);
      mq.removeEventListener?.("change", aoTrocar);
    };
  }, []);

  if (instalado) return null;

  async function instalar() {
    if (convite) {
      await convite.prompt();
      const escolha = await convite.userChoice;
      if (escolha.outcome === "accepted") setInstalado(true);
      setConvite(null);
      return;
    }
    // Sem convite do navegador (iPhone, ou navegador que não oferece):
    // abre as instruções certas para o aparelho.
    setAberto(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={instalar}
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

      {aberto && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Como instalar o aplicativo"
          onClick={() => setAberto(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-card p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="text-lg font-bold">
                {ios ? "Instalar no iPhone ou iPad" : "Instalar o aplicativo"}
              </h2>
              <button
                type="button"
                onClick={() => setAberto(false)}
                aria-label="Fechar"
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {ios ? (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  No iPhone o aplicativo <strong>não</strong> tem botão de instalar: quem instala é o
                  próprio Safari. São dois toques:
                </p>
                <ol className="space-y-3">
                  <li className="flex gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      1
                    </span>
                    <span>
                      Abra esta página no <strong>Safari</strong> (no Chrome do iPhone não funciona
                      do mesmo jeito).
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      2
                    </span>
                    <span>
                      Toque no botão <strong>Compartilhar</strong>{" "}
                      <Share className="inline h-4 w-4 align-text-bottom" /> — o quadradinho com a
                      seta para cima, na barra de baixo.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      3
                    </span>
                    <span>
                      Role e toque em <strong>Adicionar à Tela de Início</strong>{" "}
                      <SquarePlus className="inline h-4 w-4 align-text-bottom" />.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      4
                    </span>
                    <span>
                      Confirme em <strong>Adicionar</strong>. O ícone do Chip Carblock aparece na tela
                      inicial — sempre abra por ele.
                    </span>
                  </li>
                </ol>
                <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                  As notificações no iPhone só funcionam abrindo pelo ícone instalado, e do iOS 16.4
                  em diante.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  Seu navegador não mostrou o botão de instalar. Use o menu dele:
                </p>
                <ul className="space-y-2">
                  <li className="flex gap-2">
                    <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <strong>Android (Chrome):</strong> menu <strong>⋮</strong> ›{" "}
                      <strong>Instalar aplicativo</strong> (ou "Adicionar à tela inicial").
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <strong>Computador (Chrome/Edge):</strong> o ícone de instalar aparece no fim
                      da barra de endereço, ou menu <strong>⋮</strong> ›{" "}
                      <strong>Instalar Chip Carblock</strong>.
                    </span>
                  </li>
                </ul>
                <p className="rounded-lg bg-accent p-2 text-xs">
                  Depois de instalar, o Chip Carblock abre numa janela própria, sem a barra do navegador.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setAberto(false)}
              className="mt-4 w-full rounded-md bg-primary py-2 text-sm font-semibold text-primary-foreground"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}
