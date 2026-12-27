import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { LineHistory } from "@/components/app/LineHistory";
import { StockPicker } from "@/components/app/StockPicker";
import type { StockPair } from "@/lib/stock-rules";
const api = vi.hoisted(() => ({ chipOwnerFn: vi.fn(), availableStockFn: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/customers.functions", () => api);
vi.mock("@/components/app/ChipDialogs", () => ({
  ChipHistoryDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/app/CustomerDialogs", () => ({
  ChipCustomerDetails: ({ id }: { id: string }) => <div>{id}</div>,
  StockAssignment: ({ chip }: { chip: { id: string } }) => <div>{chip.id}</div>,
}));
afterEach(cleanup);
it("consulta o titular sem marcar para cancelamento", async () => {
  const mark = vi.fn();
  api.chipOwnerFn.mockResolvedValue({ client_id: "titular" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <div onClick={mark}>
        <LineHistory line={{ id: "linha", iccid: "89555" }} />
      </div>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("89555"));
  fireEvent.click(await screen.findByText("Abrir ficha do cliente atual"));
  expect(screen.getByText("titular")).toBeTruthy();
  expect(mark).not.toHaveBeenCalled();
});
it("busca só ao abrir, mantém fornecedor e operadora e envia a linha escolhida", async () => {
  api.availableStockFn.mockResolvedValue({
    rows: [{ id: "escolhido", status: "ativo", iccid: "89555" }],
    total: 1,
  });
  const par = { supplier_id: "fornecedor", carrier_id: "operadora", estoque: 1 } as StockPair;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StockPicker par={par} />
    </QueryClientProvider>,
  );
  expect(api.availableStockFn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Vincular chip"));
  fireEvent.change(screen.getByLabelText("Buscar no estoque"), { target: { value: "89 555" } });
  await waitFor(() =>
    expect(api.availableStockFn).toHaveBeenCalledWith({
      data: { supplier: "fornecedor", carrier: "operadora", q: "89555", page: 0 },
    }),
  );
  fireEvent.click(await screen.findByText("Selecionar"));
  expect(screen.getByText("escolhido")).toBeTruthy();
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ search, children }: { search: { iccid: string }; children: React.ReactNode }) => (
    <a href={search.iccid}>{children}</a>
  ),
}));
it("filtra prazos urgentes, respeita prazo manual e mantém ICCID no cancelamento", async () => {
  api.availableStockFn.mockResolvedValue({
    rows: [
      {
        id: "a",
        iccid: "89555555555555555555",
        status: "aguardando_ativacao",
        activation_deadline: "2099-01-01",
        activation_deadline_override: "2020-01-01",
        cost_cents: 0,
      },
    ],
    total: 1,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StockPicker par={{ supplier_id: "s", carrier_id: "c", estoque: 1 } as StockPair} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Vincular chip"));
  fireEvent.click(screen.getByText("Prazos urgentes"));
  await screen.findByText(/Prazo vencido.*01\/01\/2020/);
  expect(api.availableStockFn).toHaveBeenCalledWith({
    data: expect.objectContaining({ status: "urgente", page: 0 }),
  });
  expect(screen.getByText("Solicitar cancelamento").getAttribute("href")).toBe(
    "89555555555555555555",
  );
  expect(screen.getByText(/Custo cadastrado.*0,00/)).toBeTruthy();
});
