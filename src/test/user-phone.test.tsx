import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, vi, expect } from "vitest";
import { Route } from "@/routes/_authenticated/usuarios";
const { user, save } = vi.hoisted(() => ({
  user: {
    id: "1",
    full_name: "Ana",
    username: "ana",
    role: "colaborador",
    email: "ana@example.com",
    updated_at: "2026-12-01",
    active: true,
  },
  save: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useRouteContext: () => ({ me: { id: "admin" } }),
  }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/components/app/PersonalPin", () => ({ showPinSettings: vi.fn() }));
vi.mock("@/lib/api/app.functions", () => ({
  listUsersFn: async () => [user],
  updateUserFn: async () => user,
  staffAccessFn: vi.fn(),
  createUserFn: async () => user,
  adminSetCpfFn: vi.fn(),
  setActiveFn: vi.fn(),
  syncStatusFn: async () => ({ colaboradores: [], resumo: {} }),
  signupRequestsFn: async () => [],
  approveSignupFn: vi.fn(),
  rejectSignupFn: vi.fn(),
}));
vi.mock("@/components/app/BellRules", () => ({
  StaffPhone: () => null,
  useDirectory: () => ({
    list: {
      data: [{ staff: user.id, phone: "5541999991111", categories: ["linhas"], revision: 3 }],
    },
    save: { mutateAsync: save },
  }),
}));
const Page = Route.options.component as () => React.ReactElement;
it("edita o telefone no formulário e preserva a inscrição", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Editar"));
  const input = screen.getByLabelText("Telefone WhatsApp com DDD");
  expect(input).toHaveValue("5541999991111");
  fireEvent.change(input, { target: { value: "(41) 99999-2222" } });
  fireEvent.click(screen.getByLabelText(/Confirmei o número/));
  fireEvent.click(screen.getByText("Salvar"));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      rows: [
        expect.objectContaining({
          staff: "1",
          phone: "5541999992222",
          revision: 3,
          categories: ["linhas"],
        }),
      ],
    }),
  );
});
it("abre o novo usuário com telefone vazio", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Novo usuário"));
  expect(screen.getByLabelText("Telefone WhatsApp com DDD")).toHaveValue("");
});
it("exige a confirmação do bloqueio e da senha", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  await screen.findByText("Editar");
  fireEvent.click(screen.getByText("Bloquear todos os colaboradores"));
  expect(screen.getByText("Bloquear acessos")).toBeDisabled();
  fireEvent.click(screen.getByText("Confirmo esta alteração"));
  expect(screen.getByText("Bloquear acessos")).toBeEnabled();
  fireEvent.click(screen.getByText("Cancelar"));
  fireEvent.click(screen.getByText("Redefinir senha"));
  fireEvent.click(screen.getByText("Confirmo esta alteração"));
  expect(screen.getByText("Salvar senha")).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Nova senha/), { target: { value: "aleatorio-1" } });
  fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), {
    target: { value: "aleatorio-1" },
  });
  fireEvent.click(screen.getByText("Confirmo esta alteração"));
  expect(screen.getByText("Salvar senha")).toBeEnabled();
});
