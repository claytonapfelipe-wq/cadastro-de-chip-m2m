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

it("seleciona somente revendedores com os dois contatos", () => {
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
