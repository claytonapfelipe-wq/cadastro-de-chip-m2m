import { expect, it } from "vitest";
import { reviewSchema, reviewTotals } from "../lib/reseller-review";

const event = { line: "123", day: "2026-12-15", fee: 0 };
const review = reviewSchema.parse({
  source: "estimate", total: 500, report: 700, cancellation: 200,
  manual: 300, installments: 400, pendingCancel: 1, pendingResume: 1,
  events: [
    { ...event, state: "em_cancelamento" },
    { ...event, state: "cancelado", fee: 200 },
    { ...event, state: "reativacao_solicitada" },
    { ...event, state: "ativo", fee: 150 },
  ],
});

it("separa pedidos, conclusões, custos internos e valores avulsos", () => {
  expect(reviewTotals(review)).toEqual({ cancelled: 1, resumed: 1, fees: 150, difference: -200 });
});
it("distingue taxa ausente de reativação gratuita", () => {
  for (const fee of [null, 0]) {
    expect(reviewTotals({ ...review, events: [{ ...event, state: "ativo", fee }] }).fees).toBe(fee);
  }
});
