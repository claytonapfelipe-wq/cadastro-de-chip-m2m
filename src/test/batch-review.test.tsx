import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { BatchReview } from "@/components/app/BatchReview";
import { batchSchema } from "@/lib/financial-lines";
const save = vi.hoisted(() => vi.fn().mockResolvedValue(1));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/dashboard-indicadores.functions", () => ({ classifyBatchFn: save }));
it("exige revisão e ignora classificações já iguais", async () => {
  const refresh = vi.fn();
  const a = {
    id: crypto.randomUUID(),
    revision: 1,
    iccid: "01",
    msisdn: null,
    cost_cents: 399,
    destination: null,
  };
  const b = { ...a, id: crypto.randomUUID(), iccid: "02", destination: "interno" };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BatchReview rows={[a, b]} refresh={refresh} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText(/Classificar em lote/));
  fireEvent.click(screen.getByText(/Selecionar todas/));
  fireEvent.change(screen.getByLabelText("Destino do lote"), { target: { value: "interno" } });
  fireEvent.click(screen.getByText("Revisar lote"));
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirmar lote"));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith({
    data: { kind: "interno", rows: [{ id: a.id, revision: 1 }] },
  });
  expect(batchSchema.safeParse({ kind: "interno", rows: [a, a] }).success).toBe(false);
  expect(batchSchema.safeParse({ kind: "interno", rows: [a, b] }).success).toBe(true);
});
