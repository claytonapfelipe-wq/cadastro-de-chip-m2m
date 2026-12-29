import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FinancialLines } from "@/components/app/FinancialLines";
import { financialFilter } from "@/lib/financial-lines";
const load = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/dashboard-indicadores.functions", () => ({ financialLinesFn: load, classifyLineFn: vi.fn(), classifyBatchFn: vi.fn() }));
vi.mock("@/lib/api/chips.functions", () => ({ chipOptionsFn: async () => ({}) }));
vi.mock("@/components/app/CustomerDialogs", () => ({
  ChipCustomerDetails: ({ id }: { id: string }) => <p>{id}</p>,
}));
vi.mock("@/components/app/ChipDialogs", () => ({
  ChipFormDialog: ({
    focusPrice,
    onSaved,
    onClose,
  }: {
    focusPrice: string;
    onSaved: () => void;
    onClose: () => void;
  }) => (
    <button
      onClick={() => {
        onSaved();
        onClose();
      }}
    >
      {focusPrice}
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  load.mockReset();
});
const line = {
  id: "linha",
  client_id: "cliente-1",
  holder: "Ana",
  status: "ativo",
  iccid: "89555",
  cost_cents: 1000,
  sale_cents: null,
  fee: null,
};
function show(group: "mensalidades" | "uso" | "custo" | "vinculadasSemImei") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FinancialLines group={group} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}
it("reabre a lista atualizada depois de corrigir a venda", async () => {
  load.mockResolvedValueOnce({ rows: [line], total: 1 }).mockResolvedValue({ rows: [], total: 0 });
  show("mensalidades");
  await screen.findByText("Incompleto");
  fireEvent.click(screen.getByText("Editar valores"));
  fireEvent.click(await screen.findByText("sale"));
  await screen.findByText("Nenhuma linha encontrada.");
  expect(load).toHaveBeenCalledTimes(2);
});
it("exibe saldo negativo e abre o titular pelo id", async () => {
  load.mockResolvedValue({ rows: [{ ...line, sale_cents: 750 }], total: 1 });
  show("uso");
  await screen.findByText(/-R\$\s*2,50/);
  fireEvent.click(screen.getByText("Ana"));
  expect(screen.getByText("cliente-1")).toBeTruthy();
});
it("filtra custos por número e preserva a consulta de descartados", async () => {
  load.mockResolvedValue({ rows: [{ ...line, status: "descartado", cost_cents: null }], total: 1 });
  show("custo");
  fireEvent.change(screen.getByLabelText("Localizar linha"), { target: { value: "89 555" } });
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith({ data: { group: "custo", q: "89555", page: 0 } }),
  );
  await screen.findByText("Somente consulta");
  expect(screen.queryByText("Editar valores")).toBeNull();
});
it("rejeita filtros arbitrários e páginas negativas", () => {
  expect(financialFilter.safeParse({ group: "uso", page: 0, q: "123,or" }).success).toBe(false);
  expect(financialFilter.safeParse({ group: "uso", page: -1, q: "" }).success).toBe(false);
});
it("prioriza o campo de custo quando ambos os valores estão ausentes", async () => {
  load.mockResolvedValue({ rows: [{ ...line, cost_cents: null }], total: 1 });
  show("mensalidades");
  fireEvent.click(await screen.findByText("Editar valores"));
  await screen.findByText("cost");
});
it("localiza placa formatada e abre a correção de IMEI",async()=>{
  load.mockResolvedValue({rows:[{...line,imei:null,vehicle_plate:"ABC1D23"}],total:1});
  show("vinculadasSemImei");
  fireEvent.change(screen.getByLabelText("Localizar linha"),{target:{value:"abc-1d23"}});
  await waitFor(()=>expect(load).toHaveBeenCalledWith({data:{group:"vinculadasSemImei",page:0,q:"ABC1D23"}}));
  await screen.findByText(/Placa ABC1D23/);
  fireEvent.click(screen.getByText("Informar IMEI"));
  await screen.findByText("imei");
});
