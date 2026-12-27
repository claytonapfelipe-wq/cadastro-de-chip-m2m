import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ManagementReports } from "@/components/app/ManagementReports";
const prepare = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/reports.functions", () => ({ prepareReportFn: prepare }));
vi.mock("@/components/app/FinancialLines", () => ({
  FinancialLines: ({ lineId, onSaved }: { lineId: string; onSaved: () => void }) => (
    <button onClick={onSaved}>Salvar {lineId}</button>
  ),
}));
it("revisa a linha da segunda página e atualiza prévia e arquivo depois de salvar", async () => {
  const filter = { kind: "pendencias", q: "", from: "", to: "" };
  function report(n: number) {
    const lineIds = Array.from({ length: n }, (_, i) => "chip-" + i);
    return {
      filter,
      generated: "hoje",
      data: {
        lineIds,
        headers: ["Linha"],
        rows: lineIds.map((id) => [id]),
        total: ["Total"],
        note: "Teste",
      },
    };
  }
  prepare.mockResolvedValueOnce(report(11)).mockResolvedValueOnce(report(10));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ManagementReports />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Relatórios gerenciais"));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "pendencias" } });
  fireEvent.click(screen.getByText("Preparar relatório"));
  await screen.findByText("Baixar Excel");
  fireEvent.click(screen.getByText("Próxima"));
  fireEvent.click(screen.getByText("Revisar linha"));
  fireEvent.click(screen.getByText("Salvar chip-10"));
  await waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
  await screen.findByText("Baixar Excel");
  expect(screen.getByText("chip-0")).toBeTruthy();
  expect(screen.queryByText("Próxima")).toBeNull();
  expect(prepare).toHaveBeenLastCalledWith({ data: filter });
});
