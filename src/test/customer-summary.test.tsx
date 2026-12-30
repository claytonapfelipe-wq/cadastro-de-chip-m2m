import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { priceReview } from "@/lib/customer-summary";
import { Equipment, PlanTotal } from "@/components/app/CustomerSummary";

const example = {
  lines: 5,
  otherLines: 2,
  trackers: 5,
  otherTrackers: 1,
  tags: 1,
  otherTags: 0,
  monthly: 13490,
  lineMonthly: 12500,
  review: 5,
  floor: 5,
  missing: 0,
  tagMissing: 0,
};

it("separa o piso mensal de descontos por período", () => {
  expect(priceReview(2500)).toContain("mínimo");
  expect(priceReview(3000)).toContain("35");
  expect(priceReview(3500)).toBeNull();
  expect(priceReview(7500, 3)).toContain("desconto");
  expect(priceReview(42000, 12)).toBeNull();
  expect(priceReview(null)).toContain("sem preço");
});
it("separa o valor das linhas do total com AirTags", () => {
  const view = render(<PlanTotal data={example} linesOnly />);
  expect(screen.getByText(/125,00/)).toBeTruthy();
  view.rerender(<PlanTotal data={example} />);
  expect(screen.getByText(/134,90/)).toBeTruthy();
  view.rerender(<PlanTotal data={{ ...example, missing: 2 }} />);
  expect(screen.getByText(/Parcial/)).toBeTruthy();
  view.rerender(<Equipment data={example} />);
  expect(screen.getByText(/Inativos/)).toBeTruthy();
});
