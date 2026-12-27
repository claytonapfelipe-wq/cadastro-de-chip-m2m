import { it, expect } from "vitest";
import { pendingCosts, reviewBatch } from "@/lib/cancellation-review";
const rows = [
  { id: "a", supplier_id: "one", available: true },
  { id: "b", supplier_id: "two", available: true },
  { id: "c", supplier_id: "one", available: false },
  { id: "d", supplier_id: "one", available: true },
];
it("limita marcar todas ao fornecedor da seleção", () => {
  expect(reviewBatch(rows, new Set()).canSelectAll).toBe(false);
  const batch = reviewBatch(rows, new Set(["a"]));
  expect(batch.valid).toBe(true);
  expect(batch.canSelectAll).toBe(true);
  expect(batch.eligible.map((l) => l.id)).toEqual(["a", "d"]);
});
it("bloqueia lotes mistos, ocultos, vazios, indisponíveis ou acima do limite", () => {
  for (const ids of [[], ["a", "b"], ["a", "x"], ["c"], ["a", "c"]])
    expect(reviewBatch(rows, new Set(ids)).valid).toBe(false);
  const many = Array.from({ length: 501 }, (_, i) => ({
    id: String(i),
    supplier_id: "s",
    available: true,
  }));
  expect(reviewBatch(many, new Set(many.map((l) => l.id)))).toMatchObject({
    valid: false,
    canSelectAll: false,
  });
});
it("separa custo conhecido, pendente e já em prazo de conferência", () => {
  expect(
    pendingCosts([
      { cost_cents: 0, ja_podia_conferir: true },
      { cost_cents: null, ja_podia_conferir: true },
      { cost_cents: 999, ja_podia_conferir: false },
      { cost_cents: 550, ja_podia_conferir: true },
    ]),
  ).toEqual({ known: 1549, due: 550, missing: 1 });
});
