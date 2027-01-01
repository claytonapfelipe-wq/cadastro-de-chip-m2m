/**
 * Semáforo de sincronização.
 *
 * Pedido do dono (09/12/2026): com 5 colaboradores mexendo ao mesmo tempo,
 * tudo tem que atualizar sozinho. Ao lado do relógio fica:
 *   verde  = conectado ao tempo real e recebendo bem
 *   laranja = a página ficou muito tempo sem receber nada, ou a conexão caiu
 *            (aí o sistema busca a atualização por conta própria)
 *   vermelho = sem conexão com a internet
 *
 * Não é enfeite: quando o sinal cai, ele mesmo força uma atualização geral,
 * para ninguém trabalhar com dado velho achando que está tudo certo.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type EstadoSync = "sincronizado" | "desatualizado" | "offline";

/** Depois disto sem novidade, considera que pode estar velho. */
const LIMITE_MS = 90_000;
/** De quanto em quanto tempo verifica, mesmo sem evento. */
const CHECAGEM_MS = 15_000;

export function useEstadoSincronizacao(): {
  estado: EstadoSync;
  desde: number;
  verificarAgora: () => void;
} {
  const qc = useQueryClient();
  const [estado, setEstado] = useState<EstadoSync>("sincronizado");
  const ultimoSinal = useRef<number>(Date.now());

  useEffect(() => {
    let vivo = true;
    let atualizando = false;
    let conectado = false;
    const atualizar = async () => {
      if (atualizando || !navigator.onLine || document.visibilityState !== "visible") return;
      atualizando = true;
      try {
        await qc.invalidateQueries(
          { type: "active" },
          { cancelRefetch: false, throwOnError: true },
        );
        if (vivo && conectado && navigator.onLine) {
          ultimoSinal.current = Date.now();
          marcar("sincronizado");
        }
      } catch {
        marcar(navigator.onLine ? "desatualizado" : "offline");
      } finally {
        atualizando = false;
      }
    };
    let canal: ReturnType<typeof supabase.channel> | undefined;

    const marcar = (novo: EstadoSync) => {
      if (!vivo) return;
      setEstado((atual) => (atual === novo ? atual : novo));
    };

    // Realtime conectado: cada evento conta como "recebi agora".
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session || !vivo) return;

      await supabase.realtime.setAuth(session.access_token).catch(() => undefined);
      if (!vivo) return;

      canal = supabase
        .channel("estado-sincronizacao")
        .on("postgres_changes", { event: "*", schema: "public" }, () => {
          ultimoSinal.current = Date.now();
          marcar("sincronizado");
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            conectado = true;
            ultimoSinal.current = Date.now();
            marcar("sincronizado");
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            conectado = false;
            marcar("desatualizado");
          }
        });
    })();

    const onLine = () => {
      void atualizar();
    };
    const onOffline = () => marcar("offline");
    window.addEventListener("online", onLine);
    window.addEventListener("offline", onOffline);
    if (!navigator.onLine) marcar("offline");

    // Sem eventos, repetir a verificação geral apenas após outro período de silêncio.
    const timer = window.setInterval(() => {
      if (!navigator.onLine) {
        marcar("offline");
        return;
      }
      if (document.visibilityState !== "visible" || atualizando) return;
      const idade = Date.now() - ultimoSinal.current;
      if (!conectado || idade > LIMITE_MS) {
        marcar("desatualizado");
        // Atualiza por conta própria: nada de pedir para recarregar a página.
        void atualizar();
      } else {
        marcar("sincronizado");
      }
    }, CHECAGEM_MS);

    // Voltar para a aba também conta como atividade.
    const onVisivel = () => {
      if (document.visibilityState === "visible") {
        void atualizar();
      }
    };
    document.addEventListener("visibilitychange", onVisivel);

    return () => {
      vivo = false;
      window.clearInterval(timer);
      window.removeEventListener("online", onLine);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisivel);
      if (canal) void supabase.removeChannel(canal);
    };
  }, [qc]);

  return {
    estado,
    desde: ultimoSinal.current,
    verificarAgora: () => {
      ultimoSinal.current = Date.now();
      setEstado("sincronizado");
      void qc.invalidateQueries();
    },
  };
}

export const ROTULO_SYNC: Record<EstadoSync, string> = {
  sincronizado: "Sincronizado em tempo real",
  desatualizado: "Buscando atualização",
  offline: "Sem conexão",
};
