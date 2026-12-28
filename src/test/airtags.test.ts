import { expect, it } from "vitest";
import { summary, type Tag } from "@/lib/airtags";
const tag: Tag = {
  id: "a",
  name: "Teste",
  serial: "001",
  revision: 1,
  customer: "Cliente",
  customer_id: "c",
  plan_months: 3,
  plan_due: "2026-01-31",
  plan_cents: 9900,
  status: "ativa",
};
it.each([1, 3, 6, 12] as const)("projeta uma vez por ciclo de %i meses", (plan_months) => {
  const totals = Array.from(
    { length: 12 },
    (_, i) => summary([{ ...tag, plan_months }], "2026-" + String(i + 1).padStart(2, "0")).forecast,
  );
  expect(totals).toEqual(totals.map((_, i) => (i % plan_months === 0 ? 9900 : 0)));
});
it("separa canceladas e inativas, sem somar descartadas ou planos encerrados", () => {
  expect(
    summary(
      [
        tag,
        { ...tag, status: "cancelada" },
        { ...tag, status: "inativa" },
        { ...tag, status: "descartada" },
      ],
      "2026-04",
    ),
  ).toEqual({ active: 1, inactive: 1, cancelled: 1, forecast: 9900 });
});
