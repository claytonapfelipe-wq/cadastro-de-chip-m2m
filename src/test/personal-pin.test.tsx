import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { acceptablePin } from "@/lib/pin";
import { CodeCard, PinDialogs, showPinSettings } from "@/components/app/PersonalPin";
import { Route } from "@/routes/auth";
const mock = vi.hoisted(() => ({
  navigate: vi.fn(),
  login: vi.fn(),
  manage: vi.fn(),
  session: vi.fn().mockResolvedValue({ error: null }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (config: object) => ({ options: config, useSearch: () => ({}) }),
  useNavigate: () => mock.navigate,
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/app.functions", () => ({
  loginFn: mock.login,
  managePinFn: mock.manage,
  recoverPinFn: vi.fn(),
}));
vi.mock("@/lib/use-marca", () => ({ useMarca: () => ({ marca: { nome_fantasia: "Teste" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: async () => ({ data: { user: null } }), setSession: mock.session } },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("exige seis números e rejeita sequências previsíveis", () => {
  for (const s of ["123456", "654321", "000000", "123123", "515151", "012345", "34a852", "8765"])
    expect(acceptablePin(s)).toBe(false);
  expect(acceptablePin("047821")).toBe(true);
});
const Auth = Route.options.component as React.ComponentType;
function type(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
async function password(step: string) {
  mock.login.mockResolvedValueOnce({ step });
  render(<Auth />);
  type(/Usuário ou e-mail/i, "teste");
  type(/^Senha$/, "apenas-teste");
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  await screen.findByText(step === "create" ? "Crie seu PIN" : "Confirme seu PIN");
  expect(mock.session).not.toHaveBeenCalled();
}
it("não abre o painel até o administrador guardar a chave", async () => {
  await password("create");
  type(/Novo PIN/, "047821");
  type(/Repita o PIN/, "047822");
  const submit = screen.getByRole("button", { name: "Salvar PIN e continuar" });
  fireEvent.click(submit);
  expect(mock.login).toHaveBeenCalledTimes(1);
  type(/Repita o PIN/, "047821");
  mock.login.mockResolvedValueOnce({
    step: "done",
    tokens: { access_token: "mock", refresh_token: "mock" },
    code: "a".repeat(64),
  });
  fireEvent.click(submit);
  const save = await screen.findByText(/Guardei minha chave/);
  expect(mock.session).not.toHaveBeenCalled();
  fireEvent.click(save);
  await waitFor(() => expect(mock.navigate).toHaveBeenCalledWith({ to: "/painel" }));
});
it("preserva a barreira após erro e limpa o PIN", async () => {
  await password("enter");
  mock.login.mockRejectedValueOnce(new Error("PIN bloqueado por 15 minutos"));
  type(/PIN pessoal/, "047821");
  fireEvent.click(screen.getByText("Confirmar acesso"));
  await screen.findByText(/PIN bloqueado/);
  expect(screen.getByLabelText(/PIN pessoal/)).toHaveValue("");
  expect(mock.session).not.toHaveBeenCalled();
});
it("redefinição exige o PIN do administrador e o ID selecionado", async () => {
  render(<PinDialogs admin />);
  act(() => showPinSettings("teste-id", "Pessoa de teste"));
  type(/Seu PIN atual/, "047821");
  mock.manage.mockResolvedValueOnce({ code: null });
  fireEvent.click(screen.getByRole("button", { name: "Redefinir PIN de colaborador" }));
  await waitFor(() =>
    expect(mock.manage).toHaveBeenCalledWith({
      data: { op: "reset", target: "teste-id", pin: "047821" },
    }),
  );
});
it("cancelar a confirmação impede a operação", async () => {
  render(<PinDialogs admin={false} />);
  const resolve = vi.fn(),
    reject = vi.fn();
  act(() => {
    window.dispatchEvent(
      new CustomEvent("carblock:confirm", { cancelable: true, detail: { resolve, reject } }),
    );
  });
  fireEvent.click(screen.getByText("Voltar"));
  expect(reject).toHaveBeenCalledOnce();
  expect(resolve).not.toHaveBeenCalled();
});

it.each([true, false])(
  "não abre sessão para dispositivo recusado ou pendente (bloqueado=%s)",
  async (blocked) => {
    mock.login.mockResolvedValueOnce({
      step: "enter",
      known: false,
      agent: "Computador · Windows · Chrome",
    });
    render(<Auth />);
    type(/Usuário ou e-mail/i, "teste");
    type(/^Senha$/, "apenas-teste");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await screen.findByText("Novo navegador");
    type(/Nome do dispositivo/, "Notebook de teste");
    type(/PIN pessoal/, "047821");
    mock.login.mockResolvedValueOnce({ step: "denied", blocked });
    expect(screen.queryByText("Solicitar autorização")).toBeNull();
    fireEvent.click(screen.getByText("Confirmar acesso"));
    await screen.findByText(blocked ? /navegador está bloqueado/ : /Acesso pendente/);
    expect(mock.session).not.toHaveBeenCalled();
    expect(mock.navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Senha$/)).toHaveValue("");
  },
);

it("copia a chave só ao clicar e orienta a cópia manual se o navegador bloquear", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    render(<CodeCard code="teste-123" />);
    const button = screen.getByRole("button", { name: "Copiar código de recuperação" });
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText("Código copiado!");
    expect(writeText).toHaveBeenCalledWith("teste-123");
    fireEvent.click(button);
    await screen.findByText(/copie manualmente/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("pede confirmação do PIN administrativo sem solicitar liberação em navegador novo", async () => {
  mock.login.mockResolvedValueOnce({
    step: "enter",
    known: false,
    autoAdmin: true,
    agent: "Chrome",
  });
  render(<Auth />);
  type(/Usuário ou e-mail/i, "teste");
  type(/^Senha$/, "apenas-teste");
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  await screen.findByText(/Confirme seu PIN de administrador/);
  expect(screen.queryByText("Solicitar autorização")).toBeNull();
  expect(screen.getByText("Confirmar acesso")).toBeInTheDocument();
  expect(mock.session).not.toHaveBeenCalled();
});

it("mantém a senha no primeiro formulário e só a máscara no campo de PIN", async () => {
  mock.login.mockResolvedValueOnce({ step: "enter" });
  render(<Auth />);
  const pass = screen.getByLabelText(/^Senha$/);
  expect(pass).toHaveAttribute("autocomplete", "current-password");
  const first = pass.closest("form");
  type(/Usuário ou e-mail/i, "teste");
  type(/^Senha$/, "apenas-teste");
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  const field = await screen.findByLabelText(/PIN pessoal/);
  expect(first).not.toBeInTheDocument();
  expect(field.closest("form")).toHaveAttribute("autocomplete", "off");
  expect(field).toHaveAttribute("type", "text");
  expect(field).not.toHaveAttribute("name");
  type(/PIN pessoal/, "047");
  expect(field).toHaveValue("•••");
  fireEvent.change(field, { target: { value: "••", selectionStart: 1 } });
  fireEvent.change(field, { target: { value: "•4•", selectionStart: 2 } });
  type(/PIN pessoal/, "•••821");
  expect(field).toHaveValue("••••••");
  mock.login.mockRejectedValueOnce(new Error("Teste"));
  fireEvent.click(screen.getByText("Confirmar acesso"));
  await waitFor(() =>
    expect(mock.login).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ pin: "047821", password: "apenas-teste" }),
    }),
  );
});

it("confirma a troca, valida o PIN atual e exige um novo PIN diferente e confirmado", async () => {
  render(<PinDialogs admin={false} />);
  act(() => showPinSettings());
  fireEvent.click(screen.getByText("Não"));
  expect(screen.queryByLabelText("Seu PIN atual")).toBeNull();
  act(() => showPinSettings());
  fireEvent.click(screen.getByText("Sim"));
  type(/^Seu PIN atual$/, "047821");
  type(/^Novo PIN$/, "047821");
  type(/^Repita o novo PIN$/, "047821");
  const save = screen.getByText("Salvar PIN");
  expect(save).toBeDisabled();
  mock.manage.mockResolvedValueOnce({ code: null });
  fireEvent.click(screen.getByText("Validar PIN atual"));
  await screen.findByText("PIN atual confirmado");
  expect(save).toBeDisabled();
  type(/^Novo PIN$/, "836201");
  expect(save).toBeDisabled();
  type(/^Repita o novo PIN$/, "836201");
  expect(save).toBeEnabled();
  mock.manage.mockResolvedValueOnce({ code: null });
  fireEvent.click(save);
  await waitFor(() =>
    expect(mock.manage).toHaveBeenCalledWith({
      data: { op: "change", pin: "047821", candidate: "836201" },
    }),
  );
});
