import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CustomerBoard, boardSummary } from "@/components/app/CustomerBoard";
import { customerRow, customerFilter } from "@/lib/customer-rules";
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/fleet.functions", () => ({
  fleetFn: async ({ data }: { data: { op: string } }) =>
    data.op === "list"
      ? {
          admin: true,
          lines: [
            {
              id: "b",
              vehicle: "Onix",
              plate: "DEF4G56",
              model: "M16",
              platform: 3500,
              phone: "41900000002",
            },
          ],
        }
      : data.op === "catalog"
        ? [
            { model: "M16", key: "M16", tech: "4G" },
            { model: "J16", key: "J16", tech: "4G" },
          ]
        : {},
}));
vi.mock("@/lib/api/customers.functions", () => ({
  linkedLinesFn: async () => ({
    rows: [
      {
        id: "a",
        status: "ativo",
        msisdn: "41900000001",
        vehicle_model: "Corsa",
        vehicle_plate: "ABC1D23",
        tracker_model: "J16",
        iccid: "89555",
      },
    ],
    total: 1,
  }),
  assignmentSearchFn: vi.fn(),
  changeHolderFn: vi.fn(),
  customerMonthlyTotalFn: vi.fn(),
  portfolioFn: async () => ({ active: true, items: [], cancelled: 0, trackers: 0 }),
  customerDetailsFn: async () => ({ totalHistory: 0, history: [] }),
  pricesFn: vi.fn(),
}));
vi.mock("@/lib/api/airtags.functions", () => ({ tagsFn: async () => [], saveTagFn: vi.fn() }));
vi.mock("@/lib/use-edicao", () => ({ useEdicao: () => ({}) }));
const client = customerRow.parse({
  id: "1",
  name: "Marina Costa",
  email: "marina@example.com",
  phone: "41900000000",
  active: true,
  document: "123",
  revision: 1,
  chip_count: 1,
  has_service: true,
  cycles: [3],
  cycle_total: 21000,
  dates: [["2030-03-20", 3]],
  flags: 1,
  vehicles: 2,
  devices: 2,
  summary: {
    lines: 1,
    otherLines: 0,
    trackers: 1,
    otherTrackers: 0,
    tags: 1,
    otherTags: 0,
    monthly: 7000,
    ownLines: 1,
    lineMonthly: 3500,
    review: 1,
    floor: 0,
    missing: 0,
    tagMissing: 0,
  },
});
it("separa ciclos e preços ausentes", () => {
  expect(boardSummary(client)).toMatchObject({
    counts: [2, 2, 2, 1],
    plan: "Trimestral",
    due: "20/03/2030",
  });
  expect(boardSummary({ ...client, cycles: [1, 3] }).value).toBe("Por serviço");
  expect(boardSummary({ ...client, summary: { ...client.summary!, missing: 1 } }).monthly).toBe(
    "A conferir",
  );
});
it("troca cadastro, navega nas abas, filtra e abre o vínculo", async () => {
  const edit = vi.fn(),
    patch = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <div className="cb-desk">
        <CustomerBoard
          rows={[
            client,
            ...["Bruno Martins", "Clínica Horizonte", "Logística Prado"].map((name, i) => ({
              ...client,
              id: String(i + 2),
              name,
              flags: 0,
              cycles: [[1], [6], [12]][i]!,
            })),
          ]}
          total={515}
          filter={customerFilter.parse({})}
          create={vi.fn()}
          edit={edit}
          refresh={vi.fn()}
          issues={() => null}
          change={vi.fn()}
          patch={patch}
        />
      </div>
    </QueryClientProvider>,
  );
  await screen.findByText("Onix");
  await screen.findByText("Corsa");
  fireEvent.click(screen.getByText("+ Vincular chip"));
  expect(screen.getByLabelText("Buscar")).toBeTruthy();
  fireEvent.click(screen.getByText("Ajustar plano"));
  await screen.findByText("Resumo financeiro do cliente");
  fireEvent.click(screen.getByText("Histórico"));
  await screen.findByText("Página 1");
  fireEvent.click(screen.getByText("Bruno Martins"));
  fireEvent.click(screen.getByText("Editar cliente"));
  expect(edit).toHaveBeenCalledWith(expect.objectContaining({ id: "2" }));
  fireEvent.change(screen.getByLabelText("Planos"), { target: { value: "6" } });
  expect(patch).toHaveBeenCalledWith({ cycle: "6" });
  fireEvent.click(screen.getByText("Com alertas"));
  expect(patch).toHaveBeenCalledWith({ alerts: "1" });
  fireEvent.click(screen.getByLabelText("Próxima"));
  expect(patch).toHaveBeenCalledWith({ page: 1 });
});
