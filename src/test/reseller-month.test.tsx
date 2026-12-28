import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { ResellerMonth, useResellerMonth } from "@/components/app/ResellerMonth";
vi.mock("@/lib/api/reseller-invoices.functions", () => ({ invoiceListFn: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: vi.fn() }));
afterEach(cleanup);
function Page({ name }: { name: string }) {
  const [month, set] = useResellerMonth();
  return <input aria-label={name} value={month} onChange={(e) => set(e.target.value)} />;
}
it("preserva a competência ao abrir a ficha e voltar à lista e rejeita meses inválidos", () => {
  const page = (name: string) => (
    <ResellerMonth>
      <Page name={name} key={name} />
    </ResellerMonth>
  );
  const ui = render(page("Lista"));
  fireEvent.change(screen.getByLabelText("Lista"), { target: { value: "2026-11" } });
  ui.rerender(page("Ficha"));
  expect(screen.getByLabelText("Ficha")).toHaveValue("2026-11");
  fireEvent.change(screen.getByLabelText("Ficha"), { target: { value: "2026-13" } });
  expect(screen.getByLabelText("Ficha")).toHaveValue("2026-11");
  fireEvent.change(screen.getByLabelText("Ficha"), { target: { value: "2027-01" } });
  ui.rerender(page("Lista"));
  expect(screen.getByLabelText("Lista")).toHaveValue("2027-01");
});
