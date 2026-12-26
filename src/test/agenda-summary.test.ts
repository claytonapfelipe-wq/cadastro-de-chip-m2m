import { expect, it } from "vitest";
import { resumoAgenda } from "../lib/agenda-summary";

const item = {
  status: "pendente",
  atrasada: true,
  repeat_kind: "semanal",
  reminder_limit: 3,
  reminders_sent: 3,
};

it("exclui o histórico das contagens e do filtro de limite", () => {
  expect(
    resumoAgenda([item, { ...item, status: "concluida" }, { ...item, status: "cancelada" }]),
  ).toEqual({ abertas: 1, atrasadas: 1, rotinas: 1, semAvisos: [item] });
});
it("não sinaliza lembretes reprogramados nem registros sem limite", () => {
  const resumo = resumoAgenda([
    { ...item, repeat_kind: "uma_vez", reminders_sent: 0 },
    { ...item, repeat_kind: null, reminder_limit: 0 },
  ]);
  expect(resumo.rotinas).toBe(0);
  expect(resumo.semAvisos).toEqual([]);
});
it("mantém visíveis os pendentes acima de um limite reduzido", () => {
  expect(resumoAgenda([{ ...item, reminder_limit: 2 }]).semAvisos).toHaveLength(1);
});
