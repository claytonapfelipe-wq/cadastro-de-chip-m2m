import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageCampaign } from "@/components/app/MessageCampaign";
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("@/lib/api/campaign.functions", () => ({ campaignFn: vi.fn(), recentSamplesFn: vi.fn() }));
it("programa pelo modelo com seleção individual, todos, filtro e exclusão de duplicados", () => {
  const clients = ["Ana", "Bia", "Duplicado", "Incompleto"].map((name, i) => ({
    id: String(i),
    name,
    kind: "cliente",
    phone: i === 1 ? "5511999999999" : "5541999999999",
    email: i === 3 ? "" : "teste@example.com",
  }));
  const model = {
    id: "m",
    revision: 1,
    kind: "cliente",
    name: "Reajuste",
    subject: "Aviso",
    body: "Olá!",
    active: true,
  };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageCampaign preset={model} models={[model]} clients={clients} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByLabelText(/Ana/));
  expect(screen.getByText("Visualizar mensagens (1)")).toBeTruthy();
  fireEvent.click(screen.getByText("Selecionar todos os clientes"));
  expect(screen.getByText("Visualizar mensagens (2)")).toBeTruthy();
  fireEvent.click(screen.getByText("Limpar seleção"));
  fireEvent.change(screen.getByLabelText("Buscar clientes"), { target: { value: "Bia" } });
  fireEvent.click(screen.getByText("Selecionar todos do filtro"));
  expect(screen.getByText("Visualizar mensagens (1)")).toBeTruthy();
  view.unmount();
});

it("só inclui na prévia revendedores com os dois contatos", () => {
  const model = {
    id: "r",
    kind: "revendedor",
    active: true,
    name: "Resumo",
    revision: 1,
    subject: "Resumo",
    body: "Olá!",
  };
  const clients = ["Loja A", "Loja B", "Sem telefone", "Cliente"].map((name, i) => ({
    id: String(i),
    name,
    kind: i === 3 ? "cliente" : "revendedor",
    phone: i === 2 ? null : "554199999999" + i,
    email: "teste@example.com",
  }));
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageCampaign preset={model} models={[model]} clients={clients} />
    </QueryClientProvider>,
  );
  expect(screen.queryByLabelText(/Cliente/)).toBeNull();
  fireEvent.click(screen.getByText("Selecionar todos os revendedores"));
  expect(screen.getByText("Visualizar mensagens (2)")).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Loja A/));
  expect(screen.getByText("Visualizar mensagens (1)")).toBeTruthy();
  view.unmount();
});

it("junta clientes e revendedores sem incluir equipe ou repetir WhatsApp", () => {
  const clients = ["cliente", "revendedor", "equipe", "revendedor"].map((kind, i) => ({
    kind,
    id: String(i),
    name: "Pessoa " + i,
    phone: "554199999999" + (i === 3 ? 0 : i),
    email: "teste@example.com",
  }));
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageCampaign models={[]} clients={clients} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Público"), { target: { value: "ambos" } });
  fireEvent.click(screen.getByText("Selecionar todos os clientes e revendedores"));
  expect(screen.getByText("Visualizar mensagens (2)")).toBeTruthy();
  expect(screen.queryByLabelText(/Pessoa 2/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Público"), { target: { value: "cliente" } });
  expect(screen.getByText("Visualizar mensagens (0)")).toBeTruthy();
  view.unmount();
});

it("marca os 14 revendedores sem telefone e aproveita as correções sem perder a seleção", () => {
  const model = {
    id: "ano",
    kind: "revendedor",
    active: true,
    name: "Feliz Ano Novo",
    revision: 1,
    subject: "Boas festas",
    body: "Olá!",
  };
  const clients = Array.from({ length: 14 }, (_, i) => ({
    id: String(i),
    name: "Loja " + i,
    kind: "revendedor",
    phone: "",
    email: "loja" + i + "@example.com",
  }));
  const cache = new QueryClient();
  const form = () => (
    <QueryClientProvider client={cache}>
      <MessageCampaign models={[model]} clients={[...clients]} />
    </QueryClientProvider>
  );
  const view = render(form());
  fireEvent.change(screen.getByLabelText("Público"), { target: { value: "revendedor" } });
  fireEvent.change(screen.getByLabelText("Modelo para revendedores"), { target: { value: "ano" } });
  const all = screen.getByText("Selecionar todos os revendedores");
  fireEvent.click(all);
  fireEvent.click(all);
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(14);
  expect(screen.getByText("0 prontos para envio · 14 fora do envio")).toBeTruthy();
  expect(screen.getByText("Visualizar mensagens (0)")).toBeDisabled();
  expect(screen.getAllByRole("link", { name: "Corrigir cadastro em outra aba" })).toHaveLength(14);
  clients[0]!.phone = "(41) 99999-9999";
  clients[1]!.phone = "5541999999999";
  view.rerender(form());
  expect(screen.getByText("1 prontos para envio · 13 fora do envio")).toBeTruthy();
  expect(screen.getByText("Visualizar mensagens (1)")).toBeEnabled();
  clients.forEach((c, i) => (c.phone = String(5541999900000 + i)));
  view.rerender(form());
  expect(screen.getByText("Visualizar mensagens (14)")).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Modelo para revendedores"), { target: { value: "" } });
  expect(screen.getByText(/Selecione um modelo ativo acima/)).toBeTruthy();
  expect(screen.getByText("Visualizar mensagens (14)")).toBeDisabled();
  fireEvent.click(screen.getByText("Limpar seleção"));
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  view.unmount();
});

it("retira também as cópias de um WhatsApp já selecionado entre revendedores", () => {
  const clients = ["cliente", "cliente", "cliente", "revendedor"].map((kind, i) => ({
    kind,
    id: String(i),
    name: "Pessoa " + i,
    phone: i === 2 ? "5541999999998" : i === 3 ? "(41) 99999-9999" : "5541999999999",
    email: "teste@example.com",
  }));
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageCampaign models={[]} clients={clients} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Selecionar todos os clientes"));
  expect(screen.getByText("Visualizar mensagens (2)")).toBeTruthy();
  fireEvent.click(screen.getByText("Retirar números de revendedores"));
  expect(screen.getByText("Visualizar mensagens (1)")).toBeTruthy();
  expect(screen.getByLabelText(/Pessoa 2/)).toBeChecked();
  view.unmount();
});
