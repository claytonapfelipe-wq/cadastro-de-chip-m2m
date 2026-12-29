import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FinancialPending, LineReview } from "@/components/app/FinancialPending";
import { pendingGroups, reviewActiveLines } from "@/lib/financial-lines";

const load = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/dashboard-indicadores.functions", () => ({ financialPendingFn: load }));
afterEach(() => {
  cleanup();
  load.mockReset();
});
function show() {
  const open = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FinancialPending open={open} />
    </QueryClientProvider>,
  );
  return open;
}
it("separa as filas e reconsulta as contagens", async () => {
  load
    .mockResolvedValueOnce(
      pendingGroups.map((group) => ({ group, count: group === "livresComImei" ? 20 : 0 })),
    )
    .mockResolvedValue(
      pendingGroups.map((group) => ({ group, count: group === "livresComImei" ? 19 : 0 })),
    );
  const open = show();
  fireEvent.click(await screen.findByText("20"));
  expect(open).toHaveBeenCalledWith("livresComImei");
  fireEvent.click(screen.getByText("Cliente sem mensalidade"));
  expect(open).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Atualizar"));
  await screen.findByText("19");
});
it("não apresenta falha como fila vazia", async () => {
  load.mockRejectedValue(new Error("erro"));
  show();
  await screen.findByRole("alert");
  expect(screen.queryByText("Em dia")).toBeNull();
});

it("separa linhas livres uma única vez, soma centavos e abre a triagem", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  const line = {
    client_id: null,
    reseller_id: null,
    imei: null,
    vehicle_plate: null,
    last_connection_at: null,
    cost_cents: 399,
  };
  const rows = reviewActiveLines(
    [
      line,
      { ...line, cost_cents: null },
      { ...line, vehicle_plate: "ABC1234" },
      { ...line, imei: "123", cost_cents: 0 },
      { ...line, last_connection_at: "2026-05-02T00:00:00Z" },
      { ...line, last_connection_at: "2026-05-01T23:59:59Z" },
      { ...line, client_id: "cliente" },
      { ...line, reseller_id: "parceiro" },
    ],
    now,
  );
  expect(rows.map((r) => [r.group, r.count, r.cents, r.missing])).toEqual([
    ["recentes", 1, 399, 0],
    ["antigas", 1, 399, 0],
    ["identificadas", 2, 399, 1],
    ["inventario", 2, 399, 1],
  ]);
  const open = vi.fn();
  render(<LineReview rows={rows} open={open} />);
  fireEvent.click(screen.getByText("Conferir o ICCID no estoque físico"));
  expect(open).toHaveBeenCalledWith("inventario");
});
