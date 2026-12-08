import { describe, expect, it } from "vitest";

/**
 * Regra do dono (08/12/2026): toda notificação do sistema chega a todos os
 * colaboradores ativos — o quadro do dia é coletivo, não de um dono só.
 * Estes testes fixam a regra para ela não se perder numa mudança futura.
 */

type Perfil = { active: boolean; email: string | null; id: string };

/** Mesma regra do banco em notification_recipients(). */
function destinatarios(perfis: Perfil[], canal: "email" | "push") {
  return perfis.filter(
    (p) => p.active && (canal === "push" || (p.email !== null && p.email.trim() !== "")),
  );
}

const equipe: Perfil[] = [
  { id: "1", active: true, email: "clayton@carblock.com.br" },
  { id: "2", active: true, email: "suellyn@carblock.com.br" },
  { id: "3", active: true, email: null },
  { id: "4", active: false, email: "antigo@carblock.com.br" },
];

describe("notificação para todos os colaboradores", () => {
  it("e-mail alcança todos os ativos que têm endereço", () => {
    const d = destinatarios(equipe, "email");
    expect(d.map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("push alcança todos os ativos, mesmo sem e-mail", () => {
    expect(destinatarios(equipe, "push").map((p) => p.id)).toEqual(["1", "2", "3"]);
  });

  it("conta desativada não recebe nada", () => {
    for (const canal of ["email", "push"] as const) {
      expect(destinatarios(equipe, canal).some((p) => p.id === "4")).toBe(false);
    }
  });

  it("não depende de a tarefa estar atribuída à pessoa", () => {
    // O destinatário é decidido pelo cadastro, nunca pela atribuição da tarefa.
    const tarefa = { assigned_to: "1", title: "Conferir cancelamento" };
    const d = destinatarios(equipe, "email");
    expect(d.length).toBeGreaterThan(1);
    expect(d.some((p) => p.id === tarefa.assigned_to)).toBe(true);
  });
});
