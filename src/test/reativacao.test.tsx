import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lista: vi.fn(),
  fornecedores: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
vi.mock("@/lib/api/reativacao.functions", () => ({
  linhasParaReativarFn: mocks.lista,
}));
vi.mock("@/lib/api/suppliers.functions", () => ({
  listSuppliersFn: mocks.fornecedores,
}));
vi.mock("@/lib/api/customers.functions", () => ({ chipOwnerFn: vi.fn() }));
vi.mock("@/components/app/CustomerDialogs", () => ({ ChipCustomerDetails: () => null }));
vi.mock("@/components/app/ChipDialogs", () => ({
  ChipActionDialog: () => <div>dialogo-acao</div>,
  ChipDiscardDialog: () => <div>dialogo-descarte</div>,
}));

import { ReativacaoPage } from "../routes/_authenticated/reativacao";

function montar() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ReativacaoPage />
    </QueryClientProvider>,
  );
}

const linha = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  revision: 3,
  iccid: "89550680137004684580",
  msisdn: "5511987654321",
  imei: "864180033236535",
  status: "cancelado",
  cancellation_effective_at: "2026-12-10T00:00:00Z",
  reactivation_requested_at: null,
  cancellation_fee_cents: 1500,
  reactivation_fee_cents: 0,
  cost_cents: 700,
  sale_cents: null,
  exit_kind: "cancelamento",
  fornecedor: "Federal Sistemas",
  operadora: "Vivo Federal",
  ultimo_cliente: "Clayton Aparecido Felipe",
  pedido_feito: false,
  dias_cancelado: 5,
  ...over,
});

describe("aba de Reativação", () => {
  it("mostra as linhas canceladas com ICCID e os dois caminhos", async () => {
    mocks.fornecedores.mockResolvedValue({ suppliers: [] });
    mocks.lista.mockResolvedValue({
      rows: [linha()],
      total: 1,
      page: 0,
      pageSize: 25,
      counts: { disponiveis: 1, pedidas: 0 },
      custo_reativar_cents: 1500,
    });

    montar();

    // o título da tela
    expect(await screen.findByText("Reativação")).toBeTruthy();

    // a linha e o ICCID aparecem
    expect(await screen.findByText("5511987654321")).toBeTruthy();
    expect(screen.getByRole("button", {name:"89550680137004684580"})).toBeTruthy();
    expect(screen.getByText(/Custo cadastrado.*7,00/)).toBeTruthy();

    // os três caminhos
    expect(screen.getByText(/Pedir reativação/)).toBeTruthy();
    expect(screen.getByText(/Confirmar reativação/).closest("button")?.disabled).toBe(true);
    expect(screen.getByText(/Descartar/)).toBeTruthy();
  });

  it("não quebra quando não há nenhuma linha", async () => {
    mocks.fornecedores.mockResolvedValue({ suppliers: [] });
    mocks.lista.mockResolvedValue({
      rows: [],
      total: 0,
      page: 0,
      pageSize: 25,
      counts: { disponiveis: 0, pedidas: 0 },
      custo_reativar_cents: 0,
    });

    montar();
    expect(await screen.findByText("Nenhuma linha para reativar")).toBeTruthy();
  });

  it("mostra 'Reativação pedida' quando o pedido já foi feito", async () => {
    mocks.fornecedores.mockResolvedValue({ suppliers: [] });
    mocks.lista.mockResolvedValue({
      rows: [linha({ status: "reativacao_solicitada", pedido_feito: true, prazo_reativacao: "2027-01-07T13:00:00Z", revendedor: "Parceiro teste" })],
      total: 1,
      page: 0,
      pageSize: 25,
      counts: { disponiveis: 0, pedidas: 1 },
      custo_reativar_cents: 0,
    });

    montar();
    await waitFor(() => expect(screen.getByText("Reativação pedida")).toBeTruthy());
    expect(screen.getByText(/07\/01\/2027 10:00/)).toBeTruthy();
    expect(screen.getByText(/Parceiro teste/)).toBeTruthy();
    expect(screen.getByText(/Confirmar reativação/).closest("button")?.disabled).toBe(false);
    // com o pedido feito, não oferece pedir de novo
    expect(screen.queryByText(/Pedir reativação/)).toBeNull();
  });
});
