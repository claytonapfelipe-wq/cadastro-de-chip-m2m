import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Escreve "1 linha" / "5 linhas" em vez de "1 linha(s)".
 *
 * "(s)" é atalho de programador: aparece em toda tela e faz o sistema parecer
 * inacabado. O plural do português é simples — só muda quando o número é 1 —
 * então não há motivo para empurrar a decisão para quem lê.
 *
 * `zero` é opcional: "nenhuma linha" fica melhor que "0 linhas" em alguns
 * lugares (listas vazias), e pior em outros (contadores).
 */
export function plural(
  n: number | null | undefined,
  singular: string,
  pluralForma?: string,
  zero?: string,
): string {
  const v = n ?? 0;
  if (v === 0 && zero) return zero;
  return `${v.toLocaleString("pt-BR")} ${v === 1 ? singular : (pluralForma ?? `${singular}s`)}`;
}
