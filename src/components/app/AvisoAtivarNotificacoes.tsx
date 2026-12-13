import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BellRing, X, Check, Smartphone, Monitor } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ativarNotificacoes,
  estadoAtual,
  type EstadoNotificacao,
} from "@/lib/notifications";

/**
 * Aviso de ativar notificações.
 *
 * Pedido do dono: quem instala o app num aparelho novo tem de ser avisado, e
 * conseguir dar a permissão ali mesmo — no celular e no computador.
 *
 * Como se comporta:
 *  - aparece só quando o aparelho NÃO está com as notificações ligadas
 *  - some de vez quando a pessoa ativa (fica guardado no aparelho)
 *  - "Agora não" esconde por 3 dias, para não virar praga
 *  - no iPhone, fora do navegador Safari/instalado, explica que não dá
 */
const CHAVE = "carblock:convite-notificacao";
const TRES_DIAS = 3 * 24 * 60 * 60 * 1000;

function dispensadoRecentemente(): boolean {
  try {
    const v = localStorage.getItem(CHAVE);
    if (!v) return false;
    return Date.now() - Number(v) < TRES_DIAS;
  } catch {
    return false;
  }
}

export function AvisoAtivarNotificacoes() {
  const [estado, setEstado] = useState<EstadoNotificacao | "verificando">("verificando");
  const [visivel, setVisivel] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    let ativo = true;
    void estadoAtual().then((e) => {
      if (!ativo) return;
      setEstado(e);
      // Só convida se realmente falta ligar neste aparelho.
      if (e === "desligado" && !dispensadoRecentemente()) setVisivel(true);
    });
    return () => {
      ativo = false;
    };
  }, []);

  if (!visivel || estado === "verificando") return null;

  const ehCelular =
    typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);

  async function ativar() {
    setErro(null);
    setOcupado(true);
    try {
      await ativarNotificacoes();
      setEstado("ligado");
      setVisivel(false);
      qc.invalidateQueries({ queryKey: ["dispositivos"] });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível ativar agora.");
      setEstado(await estadoAtual());
    } finally {
      setOcupado(false);
    }
  }

  function agoraNao() {
    try {
      localStorage.setItem(CHAVE, String(Date.now()));
    } catch {
      // sem localStorage: só fecha nesta sessão
    }
    setVisivel(false);
  }

  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-xl border border-primary/30 bg-card p-4 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <BellRing className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Ative as notificações deste aparelho</p>
            <p className="mt-1 text-xs text-muted-foreground">
              É assim que você recebe aviso de tarefa, estoque baixo e cancelamento — mesmo com o
              sistema fechado.
            </p>
          </div>
          <button
            type="button"
            onClick={agoraNao}
            aria-label="Fechar"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {erro && (
          <p role="alert" className="mt-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">
            {erro}
          </p>
        )}

        {estado === "bloqueado" ? (
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            As notificações estão <strong>bloqueadas</strong> neste aparelho. Abra as configurações
            do navegador, procure este site e permita as notificações.
          </p>
        ) : estado === "nao_configurado" ? (
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            O sistema ainda não conseguiu buscar as chaves do aplicativo. Recarregue a página; se
            continuar, avise o administrador.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={ativar}
              disabled={ocupado}
              className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              {ocupado ? "Ativando…" : "Ativar notificações"}
            </button>
            <button
              type="button"
              onClick={agoraNao}
              className="rounded-md px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-accent"
            >
              Agora não
            </button>
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              {ehCelular ? <Smartphone className="h-3 w-3" /> : <Monitor className="h-3 w-3" />}
              vale só neste aparelho
            </span>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
