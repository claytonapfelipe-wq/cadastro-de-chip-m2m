import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { reviewRecords } from "@/lib/quality";
import { QualityReview } from "@/components/app/QualityReview";
const api = vi.hoisted(() => ({ qualityFn: vi.fn(), qualityItemFn: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/quality.functions", () => api);
vi.mock("@/lib/api/chips.functions", () => ({ chipOptionsFn: async () => ({}) }));
vi.mock("@/components/app/CustomerDialogs", () => ({
  CustomerForm: ({ initial }: { initial: { id: string } }) => <p>{initial.id}</p>,
}));
vi.mock("@/components/app/LineHistory", () => ({ LineHistory: () => null }));
vi.mock("@/components/app/ChipDialogs", () => ({ ChipFormDialog: () => null }));
afterEach(cleanup);
const ana = {
  id: "a",
  name: "Ana Sá",
  active: true,
  phone: "(41) 99999-1234",
  email: "ana@example.com",
  document: "123.456.789-01",
};
const second = {
  ...ana,
  id: "b",
  name: "ANA SA",
  phone: "+55 41 999991234",
  email: "ANA@example.com",
  document: "12345678901",
};
const line = {
  id: "c",
  msisdn: null,
  iccid: "89555",
  imei: null,
  vehicle_plate: null,
  status: "ativo" as const,
  client_id: null,
  reseller_id: null,
};
it("agrupa motivos coincidentes e não acusa homônimos sem contato em comum", () => {
  const r = reviewRecords(
    [ana, second, { ...second, id: "outro", document: "", phone: "", email: "" }],
    [],
    [],
  );
  expect(r).toHaveLength(1);
  expect(r[0]?.customers.map((c) => c.id)).toEqual(["a", "b"]);
  expect(r[0]?.reason).toContain("telefone");
  expect(r[0]?.reason).toContain("e-mail");
  expect(r[0]?.reason).toContain("CPF");
  expect(r[0]?.customers[0]).not.toHaveProperty("phone");
});
it("normaliza IMEI e placa, ignora campos vazios e descartados", () => {
  const chip = { ...line, vehicle_plate: "abc-1234", imei: "0012 3456" };
  const r = reviewRecords(
    [ana],
    [
      chip,
      { ...chip, id: "d", vehicle_plate: "ABC1234", imei: "00123456" },
      { ...chip, id: "e", status: "descartado" },
      line,
      { ...line, id: "f" },
    ],
    [],
  );
  expect(r.map((x) => x.category)).toEqual(["imei", "placa"]);
  expect(r.every((x) => x.lines.length === 2)).toBe(true);
});
it("distingue cancelamento, vínculo ausente, inativo e titularidade dupla", () => {
  const r = reviewRecords(
    [ana],
    [
      { ...line, client_id: "a", status: "cancelado" },
      { ...line, id: "d", client_id: "a", reseller_id: "r" },
      { ...line, id: "e", client_id: "inexistente" },
      { ...line, id: "f", status: "cancelado" },
    ],
    [{ id: "r", name: "Loja", active: false }],
  );
  expect(r.map((x) => x.category)).toEqual(["cancelado", "vinculo", "vinculo"]);
  expect(r[1]?.reason).toContain("mesma linha");
  expect(r[1]?.reason).toContain("inativo");
  expect(r[2]?.reason).toContain("não localizado");
});
it("consulta sob demanda e abre somente o cliente escolhido", async () => {
  api.qualityFn.mockResolvedValue({
    lines: 0,
    customers: 2,
    results: reviewRecords([ana, second], [], []),
  });
  api.qualityItemFn.mockResolvedValue({ type: "customer", row: second });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview />
    </QueryClientProvider>,
  );
  expect(api.qualityFn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Revisar cadastros"));
  const input = await screen.findByLabelText("Pesquisar alertas");
  fireEvent.change(input, { target: { value: "outro" } });
  expect(screen.queryByText("Editar cliente")).toBeNull();
  fireEvent.change(input, { target: { value: "ANA SA" } });
  fireEvent.click(screen.getAllByText("Editar cliente")[1]!);
  await waitFor(() =>
    expect(api.qualityItemFn).toHaveBeenCalledWith({ data: { type: "customer", id: "b" } }),
  );
  await screen.findByText("b");
});
