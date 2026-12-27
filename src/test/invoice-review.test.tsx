import { render, screen, fireEvent } from "@testing-library/react";
import { it, vi, expect } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InvoiceReview } from "@/components/app/InvoiceReview";
const check = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/reports.functions", () => ({ reviewInvoiceFn: check }));
vi.mock("@/lib/api/suppliers.functions", () => ({
  listSuppliersFn: async () => ({
    suppliers: [
      { id: "a", company_name: "Alpha" },
      { id: "b", company_name: "Beta" },
    ],
  }),
}));
it("envia só as colunas escolhidas e remove o relatório ao trocar o fornecedor", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InvoiceReview />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Conferir fatura"));
  await screen.findByText("Alpha");
  fireEvent.change(screen.getByLabelText(/Fornecedor/), { target: { value: "a" } });
  fireEvent.change(screen.getByLabelText("Competência"), { target: { value: "2026-02" } });
  fireEvent.change(screen.getByLabelText(/Fatura em Excel/), {
    target: {
      files: [
        { name: "a.csv", size: 100, text: async () => "ICCID;Valor;Extra\n001;12,90;privado" },
      ],
    },
  });
  const submit = await screen.findByText("Conferir cobranças", {}, { timeout: 5000 });
  const charge = { row: 2, iccid: "001", phone: "", cents: 1290 };
  check.mockResolvedValue({
    supplier: "Alpha",
    month: "2026-02",
    rows: [{ ...charge, cost: 1000, diff: 290, issues: "Acima do custo" }],
  });
  fireEvent.click(submit);
  await screen.findByText("Acima do custo");
  expect(check).toHaveBeenCalledWith({
    data: { supplier: "a", month: "2026-02", charges: [charge] },
  });
  fireEvent.change(screen.getByLabelText(/Fornecedor/), { target: { value: "b" } });
  expect(screen.queryByText("Baixar conferência Excel")).toBeNull();
});
