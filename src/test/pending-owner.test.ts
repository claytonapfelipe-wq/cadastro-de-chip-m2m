import { expect, it } from "vitest";
import { ownershipHint, planSchema } from "@/lib/service-plan";
it("aceita pendência sem inferir propriedade pelo valor", () => {
  expect(
    planSchema.parse({ mode: "pendente", months: 1, start: "2026-12-01", due: "2027-01-15" }).mode,
  ).toBe("pendente");
  expect(ownershipHint(3990)).toMatch(/internacional.*Star/);
  expect(ownershipHint(3990,"1NCE Internacional")).toContain("Geralmente é compra");
  expect(ownershipHint(3990,"Emnify Multi")).toContain("Star");
  for (const n of [2500, 3500]) expect(ownershipHint(n)).toContain("compra");
  expect(ownershipHint(4990)).toContain("internacional");
  for (const n of [5990, 7990]) expect(ownershipHint(n)).toContain("locação");
  expect(ownershipHint(420)).toContain("contrato");
});
