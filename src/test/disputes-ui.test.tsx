import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, vi, expect } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DisputeDialog } from "@/components/app/Disputes";
const save = vi.hoisted(() => vi.fn(async () => ({ id: "test" })));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/disputes.functions", () => ({
  disputeHistoryFn: async () => ({
    cases: [],
    reviews: [
      { id: 7, supplier: "a", month: "2026-01", at: "2026-02-02T12:00:00Z", count: 1, flagged: 1 },
    ],
  }),
  saveDisputeFn: save,
}));
vi.mock("@/lib/api/suppliers.functions", () => ({
  listSuppliersFn: async () => ({ suppliers: [{ id: "a", company_name: "Alpha" }] }),
}));
it("exige confirmação e mantém a referência da divergência selecionada", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DisputeDialog
        draft={{ review: 7, reference: "001 / 3", note: "Custo", amount: 1250 }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
  await screen.findByText(/Alpha.*2026-01/);
  expect(screen.getByDisplayValue("12,50")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Prazo de resposta"), { target: { value: "2026-02-10" } });
  fireEvent.click(screen.getByText("Salvar registro"));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      data: {
        kind: "open",
        review: 7,
        reference: "001 / 3",
        note: "Custo",
        due: "2026-02-10",
        amount: 1250,
      },
    }),
  );
  await screen.findByText("Registro salvo.");
});
