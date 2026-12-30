import { expect, it } from "vitest";
import { quote } from "@/lib/customer-prices";
import { consolidate } from "@/lib/company-finance";
it("calcula três planos trimestrais com desconto de 5%", () => {
  expect(quote([10500, 10500, 10500], 500, true)).toEqual({
    gross: 31500,
    off: 1575,
    total: 29925,
  });
});
it("aplica desconto fixo uma única vez em chips e tags", () => {
  expect(quote([3500, 3000, 990], 500, false).total).toBe(6990);
});
it("mantém o custo pendente e não deduz o desconto duas vezes", () => {
  const d = {
    issued: 0,
    manual: 0,
    installments: 0,
    chipRevenue: 29925,
    tagRevenue: 0,
    forecast: 0,
    cost: 2000,
    pendingCost: 399,
    cancel: 0,
    resume: 0,
    discounts: 1575,
  };
  expect(consolidate(d as Parameters<typeof consolidate>[0]).balance).toBe(27526);
});
