/**
 * "Tem outro colaborador com este cadastro aberto."
 *
 * O pedido do dono (15/12/2026): quando um colaborador abre um cliente (ou um
 * vínculo de linha) que outro já está mexendo, ele precisa ver isso e ir para
 * o próximo em vez de refazer o trabalho.
 *
 * Não é um cadeado: quem chegou primeiro segura a tela por 2 minutos,
 * renovando sozinho enquanto ela está aberta. Depois disso a reserva cai —
 * ninguém fica preso porque o colega saiu para o almoço.
 *
 * A reserva é mantida no banco (edit_locks) e chega pelo Realtime, então o
 * aviso aparece sem recarregar a página.
 */
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { claimEditFn, releaseEditFn } from "@/lib/api/customers.functions";

export type Reserva = {
  livre: boolean;
  holder_id: string;
  holder_name: string;
  desde: string;
  expira_em_segundos: number;
};

/** Renova a reserva a cada 40s: a validade é de 120s, então nunca vence à toa. */
const RENOVAR_MS = 40_000;

export function useEdicao(kind: string, id: string | null | undefined, ativo = true) {
  const claim = useServerFn(claimEditFn);
  const release = useServerFn(releaseEditFn);
  const [reserva, setReserva] = useState<Reserva | null>(null);
  const ultimo = useRef<string | null>(null);

  useEffect(() => {
    if (!ativo || !id) return;
    let vivo = true;
    ultimo.current = id;

    async function reservar() {
      if (!id) return;
      try {
        const r = await claim({ data: { kind, id } });
        if (!vivo) return;
        setReserva(r);
      } catch {
        // sem reserva não trava nada: a tela continua funcionando
      }
    }

    void reservar();
    const t = setInterval(reservar, RENOVAR_MS);

    return () => {
      vivo = false;
      clearInterval(t);
      void release({ data: { kind, id } }).catch(() => undefined);
    };
  }, [kind, id, ativo, claim, release]);

  // Ocupado por outra pessoa: o aviso é o que importa.
  const outroMexendo = Boolean(reserva && !reserva.livre);

  return {
    /** Alguém (que não é você) está com este cadastro. */
    outroMexendo,
    /** Nome de quem está, para mostrar no aviso. */
    quem: outroMexendo ? reserva?.holder_name ?? "outro colaborador" : null,
    /** Quantos segundos a reserva dele ainda vale. */
    segundos: outroMexendo ? reserva?.expira_em_segundos ?? 0 : 0,
    reserva,
    renovar: () => {
      if (id) void claim({ data: { kind, id } }).then(setReserva).catch(() => undefined);
    },
  };
}
