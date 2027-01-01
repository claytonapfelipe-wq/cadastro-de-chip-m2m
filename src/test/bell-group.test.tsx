import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { BellRules } from "@/components/app/BellRules";
const call = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => call }));
vi.mock("@/lib/api/bell.functions", () => ({ bellFn: call }));
vi.mock("@/lib/decision", () => ({ decide: async () => true }));
it("seleciona a equipe, exige telefone e mantém categorias anteriores", async () => {
  const people = [
    {
      name: "Ana",
      staff: "1",
      email: "ana@example.com",
      phone: "5541999991111",
      categories: ["estoque"],
      revision: 2,
    },
    { name: "Bia", staff: "2", email: "bia@example.com", phone: "", categories: [], revision: 0 },
  ];
  call.mockResolvedValue(people);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BellRules models={[]} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Selecionar todos"));
  expect(screen.getByLabelText("WhatsApp de Ana")).toHaveValue(people[0]!.phone);
  fireEvent.click(screen.getByText(/Reativação de chips/));
  const save = screen.getByText("Salvar alertas (2)");
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("WhatsApp de Bia"), {
    target: { value: "(41) 99999-2222" },
  });
  fireEvent.click(screen.getByText(/Confirmei os contatos/));
  fireEvent.click(save);
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith({
      data: expect.objectContaining({
        op: "batch",
        rows: [
          { ...people[0], categories: ["estoque", "reativacao"] },
          { ...people[1], phone: "5541999992222", categories: ["reativacao"] },
        ],
      }),
    }),
  );
});
