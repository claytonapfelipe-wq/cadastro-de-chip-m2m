import { it, expect } from "vitest";
import { nextDue, projected, planSchema } from "@/lib/service-plan";

it("volta ao dia original depois de fevereiro e inclui o vencimento de hoje", () => {
  expect(nextDue("2027-01-31", 1, "2027-02-01")).toBe("2027-02-28");
  expect(nextDue("2027-01-31", 1, "2027-03-01")).toBe("2027-03-31");
  expect(nextDue("2024-02-29", 12, "2028-02-29")).toBe("2028-02-29");
});
it.each([1, 3, 6, 12])("projeta apenas vencimentos a cada %i meses", (months) => {
  const line = {
    sale_cents: 3000,
    plan_months: months,
    plan_due: "2027-01-31",
    plan_cents: 3000 * months,
  };
  expect(projected(line, "2026-12")).toBe(0);
  const year = Array.from({ length: 12 }, (_, i) =>
    projected(line, "2027-" + String(i + 1).padStart(2, "0")),
  );
  expect(year.filter(Boolean)).toHaveLength(12 / months);
  expect(year.reduce((a, b) => a + b)).toBe(36000);
});
it("preserva a mensalidade antiga e rejeita vencimento anterior ao plano", () => {
  expect(projected({ sale_cents: 3500 }, "2027-02")).toBe(3500);
  expect(
    planSchema.safeParse({ mode: "compra", months: 6, start: "2027-06-01", due: "2027-05-01" })
      .success,
  ).toBe(false);
});
