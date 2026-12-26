type Item = {
  status: string;
  atrasada: boolean;
  repeat_kind: string | null;
  reminder_limit: number;
  reminders_sent: number;
};

export function atingiuLimite(t: Item) {
  return t.status === "pendente" && t.reminder_limit > 0 && t.reminders_sent >= t.reminder_limit;
}

export function resumoAgenda<T extends Item>(linhas: readonly T[]) {
  const abertas = linhas.filter((t) => t.status === "pendente");
  return {
    abertas: abertas.length,
    atrasadas: abertas.filter((t) => t.atrasada).length,
    rotinas: abertas.filter((t) => t.repeat_kind && t.repeat_kind !== "uma_vez").length,
    semAvisos: abertas.filter(atingiuLimite),
  };
}
