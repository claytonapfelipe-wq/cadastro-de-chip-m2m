import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/settings.functions", () => ({
  sendAdminNoticeFn: vi.fn(),
  noticeTargetsFn: vi.fn(async () => [
    { id: "u1", nome: "Suellyn", usuario: "suellyn", papel: "colaborador", email: "s@x.com", aparelhos: 1, celulares: 1 },
    { id: "u2", nome: "Arthur", usuario: "arthur", papel: "colaborador", email: "a@x.com", aparelhos: 0, celulares: 0 },
  ]),
  listAdminNoticesFn: vi.fn(async () => []),
  pushSetupFn: vi.fn(async () => ({ envio_pronto: true, projeto: "chipm2mcarblock", aparelhos: 1, meus_aparelhos: 1 })),
}));

import { PainelAvisoTeste } from "@/components/app/PainelAvisoTeste";

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PainelAvisoTeste />
    </QueryClientProvider>,
  );
}

describe("aviso de teste do administrador", () => {
  it("deixa escolher todos ou uma pessoa", async () => {
    montar();
    expect(await screen.findByText(/Todos os colaboradores/i)).toBeTruthy();
    expect(screen.getByText(/Uma pessoa/i)).toBeTruthy();
  });

  it("deixa escolher os canais: celular, sistema e e-mail", async () => {
    montar();
    expect(await screen.findByText(/^Celular$/)).toBeTruthy();
    expect(screen.getByText(/Sistema \(web\)/)).toBeTruthy();
    expect(screen.getByText(/^E-mail$/)).toBeTruthy();
  });

  it("mostra o botao de enviar", async () => {
    montar();
    expect(await screen.findByRole("button", { name: /Enviar aviso agora/i })).toBeTruthy();
  });

  it("avisa quantos celulares estao autorizados", async () => {
    montar();
    expect(await screen.findByText(/1 celular\(es\) autorizado/i)).toBeTruthy();
  });
});
