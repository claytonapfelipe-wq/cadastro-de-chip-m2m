import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { analyzeMargins, type ActiveLine } from "@/lib/margins";
import { Margins } from "@/components/app/Margins";
vi.mock("@/components/app/FinancialLines", () => ({
  FinancialLines: ({ lineId }: { lineId: string }) => <p>{lineId}</p>,
}));
afterEach(cleanup);
function line(
  id: string,
  client_id: string | null,
  cost_cents: number | null,
  sale_cents: number | null,
  reseller_id: string | null = null,
): ActiveLine {
  return { id, client_id, reseller_id, cost_cents, sale_cents, iccid: "89" + id, msisdn: null };
}
it("soma apenas custos positivos de ativas livres e ignora a venda histórica e o revendedor", () => {
  const { summary, customers } = analyzeMargins([
    line("a", null, 990, 2500),
    line("b", null, null, null),
    line("c", null, 0, null),
    line("d", null, 1500, 500, "r"),
  ]);
  expect(summary).toMatchObject({ idleCount: 1, idleCost: 990, idleUnknown: 1, shortfall: 0 });
  expect(customers).toHaveLength(0);
});
it("compensa vendas dentro do cliente e ordena perdas individuais sem somá-las ao saldo", () => {
  const { customers, summary } = analyzeMargins([
    line("a", "Ana", 800, 500),
    line("b", "Ana", 100, 900),
    line("c", "Bia", 1500, 750),
    line("d", "Bia", 500, 500),
  ]);
  expect(customers.map((c) => c.balance)).toEqual([500, -750]);
  expect(summary.losses.map((l) => l.id)).toEqual(["c", "a"]);
  expect(summary.shortfall).toBe(1050);
});
it("separa venda ausente, custo desconhecido e custo zero", () => {
  const { summary, customers } = analyzeMargins([
    line("a", "A", 500, 0),
    line("b", "A", 900, 600),
    line("c", "B", null, 800),
    line("d", "C", 0, 900),
    line("e", "D", 500, null),
  ]);
  expect(customers.map((c) => c.balance)).toEqual([null, null, 900, null]);
  expect(summary.incomplete).toBe(3);
  expect(summary.losses.map((l) => l.id)).toEqual(["b"]);
  expect(customers[0]?.previsto_cents).toBe(600);
});
it("permite localizar a linha, abrir o titular e revisar o estoque", () => {
  const { summary, customers } = analyzeMargins([
    line("item-1", "A", 999, 499),
    line("item-2", null, 1000, null),
  ]);
  const open = vi.fn(),
    group = vi.fn();
  render(
    <Margins
      summary={summary}
      customers={customers.map((c) => ({ ...c, nome: "Ana" }))}
      openCustomer={open}
      openGroup={group}
    />,
  );
  fireEvent.click(screen.getByText("Ver linhas para reutilizar"));
  expect(group).toHaveBeenCalledWith("ociosas");
  fireEvent.click(screen.getByText("Revisar linha"));
  expect(screen.getByText("item-1")).toBeTruthy();
  fireEvent.click(screen.getByText("Clientes com perda"));
  fireEvent.click(screen.getByText("Ana"));
  expect(open).toHaveBeenCalledWith("A");
});
it("separa o saldo calculável e permite corrigir uma linha com duas pendências", () => {
  const { summary, customers } = analyzeMargins([
    line("a", "A", null, 0),
    line("b", "A", 0, 250),
    line("c", "B", 500, 400),
    line("d", null, 400, null),
    line("e", null, null, null, "r"),
  ]);
  expect(summary).toMatchObject({ completeCount: 2, completeBalance: 150, incomplete: 1 });
  const open = vi.fn();
  render(
    <Margins
      summary={summary}
      customers={customers.map((c) => ({ ...c, nome: c.id }))}
      openCustomer={open}
      openGroup={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("Valores pendentes (1)"));
  const search = screen.getByLabelText("Buscar pendências");
  fireEvent.change(search, { target: { value: "outra linha" } });
  expect(screen.queryByText("Corrigir valores")).toBeNull();
  fireEvent.change(search, { target: { value: "89a" } });
  expect(screen.getByText("Faltam custo e mensalidade")).toBeTruthy();
  fireEvent.click(screen.getByText("A"));
  expect(open).toHaveBeenCalledWith("A");
  fireEvent.click(screen.getByText("Corrigir valores"));
  expect(screen.getByText("a")).toBeTruthy();
});
