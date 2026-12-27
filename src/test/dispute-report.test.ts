import { expect, it } from "vitest";
import { monthlyRecovery, recurringSuppliers, deadlineLabel } from "@/lib/dispute-report";
import type { Snapshot } from "@/lib/disputes";
it("calcula as entradas no mês local do lançamento e ignora notas sem recebimento", () => {
  const event = (credit: number, refund: number) => ({ credit, refund }) as Snapshot;
  expect(
    monthlyRecovery([
      {
        current: event(300, 100),
        history: [
          { at: "2026-04-01T02:30:00Z", event: event(200, 0) },
          { at: "2026-04-01T04:00:00Z", event: event(200, 0) },
          { at: "2026-04-02T04:00:00Z", event: event(300, 100) },
        ],
      },
    ]),
  ).toEqual([
    { month: "2026-04", credit: 100, refund: 100 },
    { month: "2026-03", credit: 200, refund: 0 },
  ]);
});
it("repetir uma conferência no mesmo mês não cria recorrência", () => {
  const review = { supplier: "a", month: "2026-01", flagged: 4 };
  expect(recurringSuppliers([review, review, { ...review, month: "2026-02", flagged: 0 }])).toEqual(
    [],
  );
  expect(recurringSuppliers([review, review, { ...review, month: "2026-03" }])).toEqual([
    { id: "a", count: 2 },
  ]);
});
it("separa atrasos, hoje e os três próximos dias corridos", () => {
  expect(
    ["09", "10", "13", "14"].map((day) => deadlineLabel("2026-04-" + day, "2026-04-10")),
  ).toEqual(["Em atraso", "Vence hoje", "Vence em até 3 dias", "Agendada"]);
});
