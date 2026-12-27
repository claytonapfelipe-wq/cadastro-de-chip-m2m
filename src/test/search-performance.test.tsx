import { cleanup, render, screen, fireEvent, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ListSearch } from "@/components/app/ListSearch";
import { BuscaGlobal } from "@/components/app/BuscaGlobal";
const api = vi.hoisted(() => ({ buscaGlobalFn: vi.fn(), navigate: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => api.navigate,
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/api/search.functions", () => api);
vi.mock("@/components/app/CustomerDialogs", () => ({ ChipCustomerDetails: () => null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});
it("busca pelo celular depois da pausa e abre o ICCID exato", async () => {
  api.buscaGlobalFn.mockResolvedValue({
    chips: [
      { id: "chip", msisdn: "41999990000", iccid: "00123456789", status: "ativo", cliente: "Ana" },
    ],
    clientes: [],
    revendedores: [],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BuscaGlobal />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Abrir busca global" }));
  const dialog = within(await screen.findByRole("dialog"));
  const field = dialog.getByRole("searchbox");
  for (const value of ["00", "001", "0012"]) fireEvent.change(field, { target: { value } });
  expect(api.buscaGlobalFn).not.toHaveBeenCalled();
  fireEvent.click(await dialog.findByText("41999990000"));
  expect(api.buscaGlobalFn).toHaveBeenCalledTimes(1);
  expect(api.navigate).toHaveBeenCalledWith({
    to: "/chips",
    search: expect.objectContaining({ q: "00123456789" }),
  });
});
it("ignora respostas anteriores durante a digitação e aceita Enter", async () => {
  vi.useFakeTimers();
  let resolve!: () => void;
  const onSearch = vi.fn(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  const ui = render(<ListSearch value="" onSearch={onSearch} />);
  const field = screen.getByRole("searchbox") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "An" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  fireEvent.change(field, { target: { value: "Ana" } });
  await act(async () => resolve());
  ui.rerender(<ListSearch value="An" onSearch={onSearch} />);
  expect(field.value).toBe("Ana");
  fireEvent.keyDown(field, { key: "Enter" });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  expect(onSearch.mock.calls).toEqual([["An"], ["Ana"]]);
});
it("cancela a consulta ao sair da tela", async () => {
  vi.useFakeTimers();
  const onSearch = vi.fn(async () => {});
  const ui = render(<ListSearch value="" onSearch={onSearch} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Ana" } });
  ui.unmount();
  await vi.advanceTimersByTimeAsync(500);
  expect(onSearch).not.toHaveBeenCalled();
});
