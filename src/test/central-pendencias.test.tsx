import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { CentralPendencias } from "@/components/app/CentralPendencias";
const api = vi.hoisted(() => ({
  listChipsFn: vi.fn(),
  chipOptionsFn: vi.fn(async () => ({})),
  conferencesFn: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/chips.functions", () => api);
vi.mock("@/lib/api/conferences.functions", () => api);
vi.mock("@/components/app/ChipDialogs", () => ({
  ChipActionDialog: ({ action }: { action: string }) => <p>{action}</p>,
  ChipFormDialog: ({ focusPrice }: { focusPrice: string }) => <p>Campo {focusPrice}</p>,
}));
vi.mock("@/components/app/ConferenceDialogs", () => ({
  ConferenceDialog: () => <p>Confirmar conferência</p>,
}));
vi.mock("@/components/app/EstoquePage", () => ({
  useStockBoard: () => ({
    data: {
      rows: [
        { alert_key: "a", supplier_name: "Repor", estoque: 1, minimo: 2 },
        { alert_key: "b", supplier_name: "No mínimo", estoque: 2, minimo: 2 },
        { alert_key: "c", supplier_name: "Sem compra", estoque: 0, minimo: 2, nao_pedir: true },
        {
          alert_key: "d",
          supplier_name: "Suspenso",
          estoque: 0,
          minimo: 2,
          supplier_nao_pedir: true,
        },
      ],
    },
  }),
  LinhaEstoque: () => null,
}));
const line = { id: "a", iccid: "89555", activation_deadline: "2026-10-10" };
function show(admin = false) {
  const finance = vi.fn();
  api.listChipsFn.mockResolvedValue({ rows: [line], total: 1, pageSize: 25 });
  api.conferencesFn.mockResolvedValue({
    rows: [{ ...line, deadline: "2026-10-10T12:00:00Z", overdue_seconds: 2 }],
    total: 1,
    pageSize: 25,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CentralPendencias
        counts={{ vencida: 1, proxima: 1, imei: 1 }}
        conferences={{ pending: 1, overdue: 1 }}
        finance={admin ? { linhas_sem_custo: 2, vinculadas_sem_venda: 1 } : undefined}
        onFinance={finance}
      />
    </QueryClientProvider>,
  );
  return finance;
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("omite valores e elimina grupos sem reposição", () => {
  show();
  expect(screen.queryByText("Revisar custos")).toBeNull();
  expect(screen.queryByText("Revisar mensalidades")).toBeNull();
  fireEvent.click(screen.getByText("Ver fornecedores"));
  expect(screen.getByText("Repor")).toBeTruthy();
  for (const name of ["No mínimo", "Sem compra", "Suspenso"])
    expect(screen.queryByText(name)).toBeNull();
});
it("abre os recortes financeiros do administrador", () => {
  const fn = show(true);
  fireEvent.click(screen.getByText("Revisar custos"));
  fireEvent.click(screen.getByText("Revisar mensalidades"));
  expect(fn.mock.calls).toEqual([["custo"], ["venda"]]);
});
it.each([
  ["Ativações vencidas", "vencida"],
  ["Ativações em até 7 dias", "proxima"],
])("filtra %s antes de confirmar", async (title, grace) => {
  show();
  fireEvent.click(screen.getByText(title));
  await screen.findByText(/89555/);
  expect(api.listChipsFn).toHaveBeenCalledWith({
    data: expect.objectContaining({ status: "aguardando_ativacao", grace, sort: "limite" }),
  });
  expect(screen.queryByText("chip_ativado")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar ativação" }));
  expect(screen.getByText("chip_ativado")).toBeTruthy();
});
it("busca ativas sem IMEI e abre o campo", async () => {
  show();
  fireEvent.click(screen.getByText("Preencher IMEI"));
  fireEvent.change(screen.getByLabelText("Buscar linha ou ICCID"), { target: { value: "89555" } });
  await waitFor(() =>
    expect(api.listChipsFn).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "ativo", sem_imei: "true", q: "89555" }),
    }),
  );
  fireEvent.click(await screen.findByText("Editar IMEI"));
  expect(screen.getByText("Campo imei")).toBeTruthy();
});
it("abre conferência sem solicitar chips", async () => {
  show();
  fireEvent.click(screen.getByText("Cancelamentos a conferir"));
  fireEvent.click(await screen.findByText("Conferir"));
  expect(screen.getByText("Confirmar conferência")).toBeTruthy();
  expect(api.listChipsFn).not.toHaveBeenCalled();
});
