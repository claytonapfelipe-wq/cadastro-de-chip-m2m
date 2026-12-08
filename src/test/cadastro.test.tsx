import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (o: unknown) => o,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/api/app.functions", () => ({
  registerSignupFn: vi.fn(),
  signupSchema: { parse: (v: unknown) => v },
}));

import { Route } from "@/routes/cadastro";
const Cadastro = (Route as unknown as { component: React.ComponentType }).component;

describe("cadastro com aprovação", () => {
  it("avisa que o acesso só é liberado depois da aprovação", () => {
    render(<Cadastro />);
    expect(screen.getByText(/Pedir acesso ao sistema/i)).toBeTruthy();
    expect(screen.getByText(/só é liberado depois da aprovação/i)).toBeTruthy();
  });

  it("pede nome, usuário, e-mail e senha repetida", () => {
    render(<Cadastro />);
    expect(screen.getByLabelText(/Nome completo/i)).toBeTruthy();
    expect(screen.getByLabelText(/Usuário/i)).toBeTruthy();
    expect(screen.getByLabelText(/E-mail/i)).toBeTruthy();
    expect(screen.getByLabelText(/Repetir a senha/i)).toBeTruthy();
  });
});
