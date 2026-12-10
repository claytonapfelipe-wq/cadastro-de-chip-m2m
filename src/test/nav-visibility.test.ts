import { describe, expect, it } from "vitest";
import { mostrarNoMenu, configuracaoEmFoco } from "@/lib/nav-visibility";

const dentro = { dentroDeConfiguracoes: true } as const;

describe("menu lateral", () => {
  it("o administrador não vê no menu o que mora dentro de Configurações", () => {
    expect(mostrarNoMenu(dentro, "administrador")).toBe(false);
    expect(mostrarNoMenu({ ...dentro, to: "/tarefas" } as never, "administrador")).toBe(false);
  });

  it("o colaborador continua vendo Tarefas e Agenda no menu", () => {
    expect(mostrarNoMenu(dentro, "colaborador")).toBe(true);
  });

  it("item comum aparece para os dois papéis", () => {
    expect(mostrarNoMenu({}, "administrador")).toBe(true);
    expect(mostrarNoMenu({}, "colaborador")).toBe(true);
  });

  it("permissão continua valendo: colaborador não vê tela de admin", () => {
    expect(mostrarNoMenu({ perm: "usuarios.gerenciar" }, "colaborador")).toBe(false);
    expect(mostrarNoMenu({ perm: "usuarios.gerenciar" }, "administrador")).toBe(true);
  });

  it("sem papel, nada aparece", () => {
    expect(mostrarNoMenu({}, null)).toBe(true);
    expect(mostrarNoMenu({ perm: "usuarios.gerenciar" }, null)).toBe(false);
  });
});

describe("Configurações em foco", () => {
  const telas = ["/usuarios", "/tarefas", "/agenda", "/auditoria", "/feriados"];

  it("acende em qualquer tela que mora dentro", () => {
    for (const t of telas) expect(configuracaoEmFoco(t, telas)).toBe(true);
  });

  it("acende na própria Configurações e nas abas dela", () => {
    expect(configuracaoEmFoco("/configuracoes", telas)).toBe(true);
    expect(configuracaoEmFoco("/configuracoes/email", telas)).toBe(true);
  });

  it("não acende numa tela de fora", () => {
    expect(configuracaoEmFoco("/chips", telas)).toBe(false);
    expect(configuracaoEmFoco("/painel", telas)).toBe(false);
    expect(configuracaoEmFoco("/fornecedores", telas)).toBe(false);
  });
});
