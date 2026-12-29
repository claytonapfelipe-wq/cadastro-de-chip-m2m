import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { LineDestination } from "@/components/app/LineDestination";
import { operationalSummary } from "@/lib/financial-lines";
const save = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/dashboard-indicadores.functions", () => ({ classifyLineFn: save }));
it("só salva a indicação de cancelamento após confirmação", async () => {
  const refresh = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LineDestination id="linha" revision={5} current={null} refresh={refresh} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "avaliarCancelamento" } });
  expect(save).not.toHaveBeenCalled();
  screen.getByText(/continua ativa/);
  fireEvent.click(screen.getByText("Salvar classificação"));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith({
    data: { id: "linha", revision: 5, kind: "avaliarCancelamento" },
  });
});
it("preserva custos e exclui titulares", () => {
  const line = { client_id: null, reseller_id: null, cost_cents: 399, operational_review: null };
  expect(
    operationalSummary([
      line,
      { ...line, operational_review: "interno" },
      { ...line, client_id: "a" },
      { ...line, reseller_id: "b" },
    ]).map((r) => r.cents),
  ).toEqual([399, 0, 399, 0, 0]);
});
