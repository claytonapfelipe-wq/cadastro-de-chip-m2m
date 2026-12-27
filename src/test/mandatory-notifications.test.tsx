import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AvisoAtivarNotificacoes } from "@/components/app/AvisoAtivarNotificacoes";
import { syncReminders } from "@/lib/reminder-sync";
import { ativarNotificacoes, tokenGuardado, suportaNotificacao } from "@/lib/notifications";

vi.mock("@/lib/notifications", () => ({
  ativarNotificacoes: vi.fn(),
  tokenGuardado: vi.fn(),
  suportaNotificacao: vi.fn(),
}));
vi.mock("@/lib/reminder-sync", () => ({ syncReminders: vi.fn() }));
const exit = vi.fn();
const account = { push: true, tasks: {}, defaults: null };
const permission = { permission: "granted", requestPermission: vi.fn() };
function view(id = "ana") {
  return (
    <AvisoAtivarNotificacoes key={id} userId={id} onExit={exit}>
      <div>Painel privado</div>
    </AvisoAtivarNotificacoes>
  );
}
beforeEach(() => {
  permission.permission = "granted";
  vi.stubGlobal("Notification", permission);
  vi.stubGlobal("PushManager", class {});
  vi.mocked(suportaNotificacao).mockReturnValue(true);
  vi.mocked(tokenGuardado).mockReturnValue("token");
  vi.mocked(syncReminders).mockResolvedValue(account);
  vi.mocked(ativarNotificacoes).mockResolvedValue({ token: "token", platform: "web" });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it("não abre o painel antes de registrar o aparelho para a conta", async () => {
  let confirm!: (value: { token: string; platform: "web" }) => void;
  vi.mocked(ativarNotificacoes).mockImplementation(
    () => new Promise((resolve) => (confirm = resolve)),
  );
  render(view());
  await waitFor(() => expect(ativarNotificacoes).toHaveBeenCalledWith(false));
  expect(screen.queryByText("Painel privado")).toBeNull();
  confirm({ token: "novo", platform: "web" });
  await screen.findByText("Painel privado");
  expect(permission.requestPermission).not.toHaveBeenCalled();
});
it("pede permissão por clique e confirma os avisos da conta", async () => {
  permission.permission = "default";
  permission.requestPermission.mockImplementation(async () => (permission.permission = "granted"));
  vi.mocked(syncReminders).mockResolvedValueOnce({ ...account, push: false });
  render(view());
  expect(permission.requestPermission).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText("Ativar notificações"));
  await screen.findByText("Painel privado");
  expect(syncReminders).toHaveBeenCalledWith("ana", { push: true });
});
it("não aceita token antigo com permissão negada e permite sair", async () => {
  permission.permission = "denied";
  render(view());
  fireEvent.click(await screen.findByText("Verificar novamente"));
  expect(screen.queryByText("Painel privado")).toBeNull();
  expect(ativarNotificacoes).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Sair"));
  expect(exit).toHaveBeenCalledOnce();
});
it("bloqueia se o servidor recusar o registro e permite tentar novamente", async () => {
  vi.mocked(ativarNotificacoes).mockRejectedValueOnce(Error("falha"));
  render(view());
  await screen.findByText(/Não foi possível confirmar/);
  expect(screen.queryByText("Painel privado")).toBeNull();
  fireEvent.click(screen.getByText("Verificar novamente"));
  await screen.findByText("Painel privado");
});
it("revalida a permissão na volta ao aplicativo", async () => {
  render(view());
  await screen.findByText("Painel privado");
  permission.permission = "denied";
  fireEvent.focus(window);
  await screen.findByText(/estão bloqueadas/);
  expect(screen.queryByText("Painel privado")).toBeNull();
});
it("bloqueia navegador sem suporte", async () => {
  vi.mocked(suportaNotificacao).mockReturnValue(false);
  render(view());
  await screen.findByText(/não oferece/);
  expect(screen.queryByText("Painel privado")).toBeNull();
});
it("não reutiliza a confirmação de outra conta", async () => {
  const { rerender } = render(view());
  await screen.findByText("Painel privado");
  vi.mocked(syncReminders).mockResolvedValue({ ...account, push: false });
  rerender(view("bia"));
  await screen.findByText("Ativar notificações");
  expect(screen.queryByText("Painel privado")).toBeNull();
  expect(syncReminders).toHaveBeenLastCalledWith("bia");
});
it("exige ativação em outro aparelho mesmo com a conta habilitada", async () => {
  vi.mocked(tokenGuardado).mockReturnValue(null);
  render(view());
  await screen.findByText("Ativar notificações");
  expect(screen.queryByText("Painel privado")).toBeNull();
});

it("orienta a instalação no iPhone e libera o PWA já autorizado", async () => {
  vi.stubGlobal("navigator", { userAgent: "iPhone", standalone: false, serviceWorker: {} });
  const page = render(view());
  await screen.findByText(/Adicionar à Tela de Início/);
  expect(screen.queryByText("Painel privado")).toBeNull();
  page.unmount();
  vi.stubGlobal("navigator", { userAgent: "iPhone", standalone: true, serviceWorker: {} });
  render(view());
  await screen.findByText("Painel privado");
});

it("mantém o bloqueio se a conta não confirmar a ativação", async () => {
  vi.mocked(syncReminders).mockResolvedValue({ ...account, push: false });
  render(view());
  fireEvent.click(await screen.findByText("Ativar notificações"));
  await screen.findByText(/Não foi possível confirmar/);
  expect(screen.queryByText("Painel privado")).toBeNull();
});

it("orienta o desbloqueio e registra o aparelho quando a chave do site é ligada", async () => {
  permission.permission = "denied";
  vi.mocked(tokenGuardado).mockReturnValue(null);
  render(view());
  fireEvent.click(await screen.findByText("Verificar novamente"));
  expect(screen.getByRole("alert").textContent).toContain("ainda informa bloqueio");
  expect(permission.requestPermission).not.toHaveBeenCalled();
  permission.permission = "granted";
  fireEvent.focus(window);
  await screen.findByText("Painel privado");
  expect(ativarNotificacoes).toHaveBeenCalledOnce();
  expect(permission.requestPermission).not.toHaveBeenCalled();
});

it("pede a permissão no próprio clique após redefinir e orienta se o aviso for dispensado", async () => {
  permission.permission = "denied";
  permission.requestPermission.mockResolvedValue("default");
  render(view());
  const button = await screen.findByText("Verificar novamente");
  permission.permission = "default";
  fireEvent.click(button);
  expect(permission.requestPermission).toHaveBeenCalledOnce();
  expect(syncReminders).not.toHaveBeenCalled();
  await screen.findByText("Redefinir permissão");
  expect(screen.queryByText("Painel privado")).toBeNull();
});

it("detecta permissão liberada mesmo sem evento de foco", async () => {
  permission.permission = "denied";
  vi.mocked(tokenGuardado).mockReturnValue(null);
  render(view());
  await screen.findByText(/estão bloqueadas/);
  permission.permission = "granted";
  await screen.findByText("Painel privado", {}, {timeout: 3000});
  expect(permission.requestPermission).not.toHaveBeenCalled();
});

it("abre o preview sem registrar aparelho ou alterar preferências mesmo após recuperar o foco", async () => {
  const preview = await import("@/lib/notification-preview");
  const check = vi.spyOn(preview, "notificationPreview").mockReturnValue(true);
  try {
    permission.permission = "denied";
    render(view());
    await screen.findByText("Modo de visualização.");
    fireEvent.focus(window);
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.getByText("Painel privado")).toBeTruthy();
    expect(screen.queryByText("Notificações obrigatórias")).toBeNull();
    expect(permission.requestPermission).not.toHaveBeenCalled();
    expect(ativarNotificacoes).not.toHaveBeenCalled();
    expect(syncReminders).not.toHaveBeenCalled();
  } finally {
    check.mockRestore();
  }
});
