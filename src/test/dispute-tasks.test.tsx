import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { DisputeTasks } from "@/components/app/DisputeTasks";
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/disputes.functions", () => ({
  disputeHistoryFn: async () => ({
    viewer: "admin",
    cases: [false, true].map((closed) => ({
      id: String(closed),
      current: {
        reference: closed ? "Encerrada123" : "Aberta123",
        month: "2026-01",
        closed,
        due: "2026-02-01",
        review: 1,
        credit: 100,
        refund: 0,
        amount: 1200,
        revision: 2,
      },
      history: [],
    })),
    reviews: [{ supplier: "a", id: 1, month: "2026-01" }],
  }),
  saveDisputeFn: vi.fn(),
}));
vi.mock("@/lib/api/suppliers.functions", () => ({
  listSuppliersFn: async () => ({ suppliers: [] }),
}));
it("mostra somente contestações abertas e abre a tratativa selecionada", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DisputeTasks />
    </QueryClientProvider>,
  );
  await screen.findByText(/Aberta123/);
  expect(screen.queryByText(/Encerrada123/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Minhas contestações"));
  expect(screen.queryByText(/Aberta123/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Minhas contestações"));
  fireEvent.click(screen.getByText("Registrar tratativa"));
  await screen.findByText(/Saldo.*11,00/);
  expect(screen.getByDisplayValue("2026-02-01")).toBeTruthy();
});
