import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CustomerEmail } from "@/components/app/CustomerEmail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it("copia somente o endereço sem abrir a ficha ou enviar o formulário", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const action = vi.fn();
  render(<form onClick={action} onSubmit={action}><CustomerEmail email=" teste@example.org " /></form>);
  fireEvent.click(screen.getByRole("button", { name: /Copiar e-mail/ }));
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(writeText).toHaveBeenCalledWith("teste@example.org");
  expect(action).not.toHaveBeenCalled();
});

it("orienta a cópia manual se o navegador bloquear o acesso", async () => {
  vi.stubGlobal("navigator", {});
  render(<CustomerEmail email="teste@example.org" />);
  fireEvent.click(screen.getByRole("button", { name: /Copiar e-mail/ }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
});

it("omite o botão quando o endereço está vazio", () => {
  const { container } = render(<CustomerEmail email=" " />);
  expect(container.childElementCount).toBe(0);
});
