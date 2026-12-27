import { notificationTTL } from "./notification-hours";
/**
 * Avisos em tempo real no navegador e no PWA.
 *
 * O pedido do dono (08/12/2026): o aviso tem que chegar NA HORA, no sino e
 * com som — não só ao recarregar a página. O mesmo vale para o app instalado.
 *
 * Como funciona: o banco tem uma tabela de "avisos" (realtime_pings). Quem
 * precisa avisar alguém grava uma linha; o Supabase entrega essa linha pelo
 * canal de tempo real para todo navegador aberto, e aqui a gente:
 *   1. recarrega o sino (sino mostra o aviso na hora);
 *   2. mostra um balão no canto da tela;
 *   3. toca um som;
 *   4. se o app estiver instalado (PWA) ou a aba em segundo plano, avisa pelo
 *      próprio sistema do aparelho, que aparece fora do navegador.
 *
 * O som é gerado pelo próprio navegador (Web Audio), sem arquivo para baixar
 * e sem depender de permissão de autoplay do áudio: o navegador só exige que
 * a pessoa tenha interagido com a página uma vez, e no sistema logado isso
 * sempre acontece.
 */
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { atualizarIndicadoresDeChips } from "./chip-sync";

type Aviso = {
  id: number;
  kind: string;
  title: string | null;
  body: string | null;
  href: string | null;
  target_user: string | null;
};

/**
 * O navegador só libera som depois de um gesto da pessoa (clique, toque).
 * Por isso guardamos um contexto criado no primeiro clique: assim o aviso que
 * chega sozinho, mais tarde, já tem por onde tocar. Sem isso o som é bloqueado
 * em silêncio, que foi exatamente a queixa do dono.
 */
let ctxCompartilhado: AudioContext | null = null;

function contexto(): AudioContext | null {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!ctxCompartilhado) {
    try {
      ctxCompartilhado = new Ctx();
    } catch {
      return null;
    }
  }
  if (ctxCompartilhado.state === "suspended") void ctxCompartilhado.resume().catch(() => undefined);
  return ctxCompartilhado;
}

/** Destrava o som no primeiro toque/clique da pessoa. Idempotente. */
export function liberarSom(): void {
  const ctx = contexto();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    ganho.gain.value = 0.0001; // silencioso: só para o navegador liberar
    osc.connect(ganho);
    ganho.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    /* ignora */
  }
}

/** Toca dois toques curtos, no tom do sistema. Silencioso se o navegador barrar. */
export function tocarAviso(): void {
  if (!notificationTTL()) return;
  try {
    const ctx = contexto();
    if (!ctx) return;
    const agora = ctx.currentTime;

    // Duas notas curtas (lá e dó), com um pequeno atraso entre elas.
    [880, 1174.7].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const inicio = agora + i * 0.18;
      ganho.gain.setValueAtTime(0.0001, inicio);
      ganho.gain.exponentialRampToValueAtTime(0.28, inicio + 0.02);
      ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.17);
      osc.connect(ganho);
      ganho.connect(ctx.destination);
      osc.start(inicio);
      osc.stop(inicio + 0.18);
    });

  } catch {
    /* som é um extra: falhar aqui nunca pode quebrar o aviso */
  }
}

/** Avisa pelo sistema do aparelho — é o que aparece com o app em segundo plano. */
async function avisarNoAparelho(titulo: string, corpo: string): Promise<void> {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      if (!notificationTTL()) return;
      await reg.showNotification(titulo, {
        body: corpo,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: "carblock",
        data: { url: "/painel" },
      } as NotificationOptions);
      return;
    }
    new Notification(titulo, { body: corpo, icon: "/icon-192.png" });
  } catch {
    /* sem permissão ou sem service worker: o balão na tela já resolveu */
  }
}

/**
 * Escuta os avisos do banco e entrega na hora.
 * Deve ser chamado uma vez, dentro da área logada.
 */
export function useAvisosEmTempoReal(): void {
  const qc = useQueryClient();
  const ultimo = useRef<number>(0);

  useEffect(() => {
    let parar: (() => void) | undefined;
    let cancelado = false;

    void (async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return; // sem login não escuta nada
      if (cancelado) return;

      // O token entra no canal para o banco saber quem é (a política filtra).
      supabase.realtime.setAuth(session.access_token).catch(() => undefined);

      const canal = supabase
        .channel("avisos-tempo-real")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "realtime_pings" },
          (payload) => {
            const a = payload.new as unknown as Aviso;
            if (!a) return;
            if (ultimo.current >= a.id) return; // proteção contra repetição
            ultimo.current = a.id;

            const titulo = a.title || "CarBlock Rastreadores";
            const corpo = a.body || "Você tem uma novidade no sistema.";

            // 1) o sino atualiza na hora
            void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
            void qc.invalidateQueries({ queryKey: ["avisos-admin"] });
            void qc.invalidateQueries({ queryKey: ["tarefas-badge"] });
            void qc.invalidateQueries({ queryKey: ["agenda-pessoal"] });
            void qc.invalidateQueries({ queryKey: ["tarefas"] });
            void qc.invalidateQueries({ queryKey: ["stock-board"] });
            void qc.invalidateQueries({ queryKey: ["stock-requests"] });
            void qc.invalidateQueries({ queryKey: ["dashboard"] });
            atualizarIndicadoresDeChips(qc);

            if (!notificationTTL()) return;
            // 2) balão na tela
            toast(titulo, {
              description: corpo,
              duration: 8000,
              action: {
                label: "Ver",
                onClick: () => {
                  window.location.assign(a.href || "/painel");
                },
              },
            });

            // 3) som
            tocarAviso();

            // 4) app instalado ou aba em segundo plano: avisa pelo aparelho
            if (document.visibilityState !== "visible") {
              void avisarNoAparelho(titulo, corpo);
            }
          },
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "chips" }, () => {
          // INSERT, UPDATE e mudanças de situação chegam para todos os colaboradores
          // conectados pela publicação supabase_realtime; cada consulta é recalculada no banco.
          atualizarIndicadoresDeChips(qc);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_manual_charges" }, () => {
          for (const key of ["reseller-manual-charges","reseller-finance-summary","reseller-dashboard",
            "reseller-invoices","invoice-list","avisos-admin"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_invoices" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_installments" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_installment_plans" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_service_orders" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_charges" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_vehicle_counts" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "reseller_vehicle_movements" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "resellers" }, () => {
          for (const key of ["reseller-finance-summary","reseller-dashboard","resellers","reseller-detail",
            "reseller-lines","invoice-list","reseller-invoices","reseller-installments",
            "reseller-service-orders","reseller-charges","reseller-movements"]) {
            void qc.invalidateQueries({queryKey:[key]});
          }
        })
        .subscribe();

      parar = () => {
        void supabase.removeChannel(canal);
      };
    })();

    return () => {
      cancelado = true;
      parar?.();
    };
  }, [qc]);
}
