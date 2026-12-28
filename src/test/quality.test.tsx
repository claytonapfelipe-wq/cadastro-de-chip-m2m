import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { reviewRecords } from "@/lib/quality";
import { QualityReview } from "@/components/app/QualityReview";
const api = vi.hoisted(() => ({
  unlinkedLinesFn: vi.fn(),
  qualityFn: vi.fn(),
  qualityItemFn: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/quality.functions", () => api);
vi.mock("@/lib/api/chips.functions", () => ({ chipOptionsFn: async () => ({}) }));
vi.mock("@/components/app/CustomerDialogs", () => ({
  CustomerForm: ({
    initial,
    nextCustomer,
  }: {
    initial: { id: string };
    nextCustomer?: () => void;
  }) => (
    <>
      <p>{initial.id}</p>
      {nextCustomer && <button onClick={nextCustomer}>Avançar</button>}
    </>
  ),
}));
vi.mock("@/components/app/LineHistory", () => ({ LineHistory: () => null }));
vi.mock("@/components/app/ChipDialogs", () => ({
  ChipFormDialog: ({
    initial,
    focusPrice,
    nextChip,
  }: {
    initial: { id: string };
    focusPrice: string;
    nextChip?: () => void;
  }) => (
    <div>
      {initial.id} · {focusPrice}
      {nextChip && <button onClick={nextChip}>Próximo chip</button>}
    </div>
  ),
}));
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
  expect(r.filter((x) => x.category === "clientes")).toHaveLength(1);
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
  expect(r.filter((x) => x.category !== "cadastro").map((x) => x.category)).toEqual([
    "imei",
    "placa",
  ]);
  expect(r.filter((x) => x.category !== "cadastro").every((x) => x.lines.length === 2)).toBe(true);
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
  expect(r.filter((x) => x.category !== "cadastro").map((x) => x.category)).toEqual([
    "cancelado",
    "vinculo",
    "vinculo",
  ]);
  expect(r.find((x) => x.category === "vinculo")?.reason).toContain("mesma linha");
  expect(r.find((x) => x.category === "vinculo")?.reason).toContain("inativo");
  expect(r.filter((x) => x.category === "vinculo")[1]?.reason).toContain("não localizado");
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

import { isUnlinked } from "@/lib/quality";
it("aponta campos pendentes sem enviar endereço ou dados de contato no relatório", () => {
  const ready = {
    ...ana,
    document: "52998224725",
    cep: "83700000",
    logradouro: "Rua Teste",
    bairro: "Centro",
    numero: "S/N",
    cidade: "Araucária",
    uf: "PR",
    pais: "Brasil",
  };
  expect(reviewRecords([ready, { ...second, name: "Outro", active: false }], [], [])).toEqual([]);
  const alerts = reviewRecords([{ ...ready, numero: "", cep: null }], [], []);
  expect(alerts.map((x) => x.reason)).toEqual(["Conferir CEP, número"]);
  expect(alerts[0]?.customers[0]).not.toHaveProperty("logradouro");
});
it("aponta preço e veículo apenas no vínculo ativo de cliente", () => {
  const active = { ...line, client_id: "a", sale_cents: 0 };
  const alerts = reviewRecords(
    [ana],
    [
      active,
      { ...active, id: "d", status: "cancelado" },
      { ...active, id: "e", client_id: null, reseller_id: "r" },
      { ...active, id: "f", sale_cents: 990, imei: "1234", vehicle_plate: "ABC1234" },
    ],
    [{ id: "r", name: "Loja", active: true }],
  );
  expect(
    alerts
      .filter((x) => ["mensalidade", "veiculo"].includes(x.category))
      .map((x) => x.lines[0]?.id),
  ).toEqual(["c", "c"]);
  expect(alerts.find((x) => x.category === "veiculo")?.reason).toContain("placa e IMEI");
  expect(
    [
      line,
      active,
      { ...line, reseller_id: "r" },
      { ...line, status: "aguardando_ativacao" as const },
    ].filter(isUnlinked),
  ).toEqual([line]);
});
it("pagina as linhas livres e bloqueia o vínculo quando o titular mudou", async () => {
  api.qualityFn.mockResolvedValue({ customers: 1, lines: 16, free: 16, results: [] });
  api.unlinkedLinesFn.mockImplementation(async ({ data }) => ({
    total: 16,
    rows: [{ ...line, id: "item" + data.page, iccid: "89555" + data.page }],
  }));
  api.qualityItemFn.mockResolvedValue({ type: "chip", row: { ...line, client_id: "a" } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar cadastros"));
  fireEvent.click(await screen.findByText(/Ativas sem vínculo/));
  fireEvent.click(await screen.findByText("Próxima"));
  await screen.findByText(/895551/);
  fireEvent.click(screen.getByText("Vincular cliente"));
  await screen.findByText("Linha indisponível");
  expect(api.qualityItemFn).toHaveBeenCalledWith({ data: { id: "item1", type: "chip" } });
});

it("prioriza clientes com linha ativa e combina pendência, vínculo e pesquisa", async () => {
  const results = reviewRecords(
    [ana, { ...second, name: "Zilda", numero: "10" }],
    [
      { ...line, client_id: "b" },
      { ...line, id: "cancelada", status: "cancelado", client_id: "a" },
    ],
    [],
  );
  const clients = results.filter((r) => r.category === "cadastro");
  expect(clients.map((r) => r.activeLines)).toEqual([1, 0]);
  api.qualityFn.mockResolvedValue({ customers: 2, lines: 2, results, free: 0 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar cadastros"));
  fireEvent.click(await screen.findByText(/Clientes incompletos · 2/));
  fireEvent.change(screen.getByRole("combobox", { name: /Campo a revisar/ }), {
    target: { value: "numero" },
  });
  expect(screen.getAllByText("Editar cliente")).toHaveLength(1);
  fireEvent.click(screen.getByLabelText("Somente com linha ativa"));
  expect(screen.getByText("Nenhum alerta neste filtro.")).toBeTruthy();
  fireEvent.click(screen.getByText("Limpar filtros"));
  expect(screen.getAllByText("Editar cliente")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Pesquisar alertas"), { target: { value: "Zilda" } });
  expect(screen.getByText("1 linha ativa")).toBeTruthy();
});
it("segue a ordem filtrada sem incluir fichas fora do filtro nem voltar ao início", async () => {
  const results = reviewRecords(
    [
      ana,
      { ...ana, id: "ignore", name: "Bia", numero: "10" },
      { ...ana, id: "last", name: "Clara" },
    ],
    [],
    [],
  );
  api.qualityFn.mockResolvedValue({ results, customers: 3, lines: 0, free: 0 });
  api.qualityItemFn.mockImplementation(async ({ data }) => ({ type: "customer", row: data }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar cadastros"));
  fireEvent.click(await screen.findByText(/Clientes incompletos · 3/));
  fireEvent.change(screen.getByRole("combobox", { name: /Campo a revisar/ }), {
    target: { value: "numero" },
  });
  fireEvent.click(screen.getAllByText("Editar cliente")[0]!);
  fireEvent.click(await screen.findByText("Avançar"));
  await screen.findByText("last");
  expect(screen.queryByText("Avançar")).toBeNull();
});

import { CustomerIssues } from "@/components/app/CustomerIssues";
it("mostra apenas pendências ativas e abre o campo escolhido sem carregar o relatório", () => {
  const edit = vi.fn();
  const customer = {
    ...ana,
    document: "52998224725",
    revision: 1,
    chip_count: 0,
    cep: "83700000",
    cidade: "Araucária",
    uf: "PR",
    logradouro: "Rua A",
    bairro: "Centro",
    pais: "Brasil",
  };
  const { rerender } = render(<CustomerIssues customer={customer} edit={edit} />);
  fireEvent.click(screen.getByText("1 campo para revisar"));
  fireEvent.click(screen.getByRole("button", { name: "Revisar número de Ana Sá" }));
  expect(edit).toHaveBeenCalledWith("numero");
  rerender(<CustomerIssues customer={{ ...customer, numero: "S/N" }} edit={edit} />);
  expect(screen.queryByText(/campo para revisar/)).toBeNull();
  rerender(<CustomerIssues customer={{ ...customer, active: false }} edit={edit} />);
  expect(screen.queryByText(/campo para revisar/)).toBeNull();
});
it("abre a central pela aba Clientes já filtrada por fichas incompletas", async () => {
  api.qualityFn.mockResolvedValue({
    customers: 1,
    lines: 1,
    free: 0,
    results: reviewRecords([ana], [{ ...line, client_id: "a" }], []),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview customerEntry />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar clientes incompletos"));
  await screen.findByText("Editar cliente");
  expect(
    screen.getByRole("button", { name: /Clientes incompletos/ }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(screen.queryByText("Informar mensalidade")).toBeNull();
});

it("na aba Chips mantém só alertas de linhas e o acesso à fila sem vínculo", async () => {
  api.qualityFn.mockResolvedValue({
    customers: 1,
    lines: 2,
    free: 1,
    results: reviewRecords([ana], [{ ...line, client_id: "a" }], []),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview chipsOnly />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar chips"));
  await screen.findByText("Informar mensalidade");
  expect(screen.getByText("Completar veículo")).toBeTruthy();
  expect(screen.queryByText(/Clientes incompletos/)).toBeNull();
  expect(screen.getByText("Ativas sem vínculo · 1")).toBeTruthy();
});

it("avança entre veículos da pesquisa e seleciona a próxima pendência sem reiniciar a fila", async () => {
  const lines = [
    { ...line, id: "um", client_id: "a", iccid: "8901" },
    { ...line, id: "dois", client_id: "a", iccid: "7000" },
    { ...line, id: "tres", client_id: "a", iccid: "8903", imei: "12345" },
  ];
  api.qualityFn.mockResolvedValue({
    customers: 1,
    lines: 3,
    free: 0,
    results: reviewRecords([ana], lines, []),
  });
  api.qualityItemFn.mockImplementation(async ({ data }) => ({ type: "chip", row: data }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityReview chipsOnly />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Revisar chips"));
  fireEvent.click(await screen.findByText(/Sem placa ou IMEI · 3/));
  fireEvent.change(screen.getByLabelText("Pesquisar alertas"), { target: { value: "89" } });
  fireEvent.click(screen.getAllByText("Completar veículo")[0]!);
  await screen.findByText("um · imei");
  fireEvent.click(screen.getByText("Próximo chip"));
  await screen.findByText("tres · vehicle_plate");
  expect(screen.queryByText("Próximo chip")).toBeNull();
});
