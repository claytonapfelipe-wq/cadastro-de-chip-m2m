import { describe, expect, it } from "vitest";
import { can, checkStatusChange, createUserSchema, isRateLimited } from "@/lib/user-rules";
import { formatDateTimeBR } from "@/lib/datetime";

const base = {
  actorId: "a",
  targetId: "b",
  targetIsActiveAdmin: false,
  activeAdminCount: 2,
  nextActive: true,
  nextRole: "colaborador" as const,
};

describe("permissões por perfil", () => {
  it("somente administrador gerencia usuários e lê auditoria", () => {
    expect(can("administrador", "usuarios.gerenciar")).toBe(true);
    expect(can("administrador", "auditoria.ler")).toBe(true);
    expect(can("colaborador", "usuarios.gerenciar")).toBe(false);
    expect(can("colaborador", "auditoria.ler")).toBe(false);
    expect(can(null, "usuarios.gerenciar")).toBe(false);
  });
});

describe("regras de status", () => {
  it("impede autodesativação", () => {
    expect(checkStatusChange({ ...base, targetId: "a", nextActive: false })).toMatch(
      /própria conta/,
    );
  });
  it("impede remover o próprio perfil de administrador", () => {
    expect(checkStatusChange({ ...base, targetId: "a", targetIsActiveAdmin: true })).toMatch(
      /próprio perfil/,
    );
  });
  it("impede desativar o último administrador ativo", () => {
    expect(
      checkStatusChange({
        ...base,
        targetIsActiveAdmin: true,
        activeAdminCount: 1,
        nextActive: false,
        nextRole: "administrador",
      }),
    ).toMatch(/último administrador/);
  });
  it("permite desativar administrador quando há outro ativo", () => {
    expect(
      checkStatusChange({
        ...base,
        targetIsActiveAdmin: true,
        activeAdminCount: 2,
        nextActive: false,
        nextRole: "administrador",
      }),
    ).toBeNull();
  });
});

describe("limite de tentativas de login", () => {
  it("bloqueia com 5 falhas no mesmo usuário ou 20 no mesmo IP", () => {
    expect(isRateLimited(4, 0)).toBe(false);
    expect(isRateLimited(5, 0)).toBe(true);
    expect(isRateLimited(0, 20)).toBe(true);
  });
});

describe("validação de conta", () => {
  it("exige senha com pelo menos 8 caracteres", () => {
    const r = createUserSchema.safeParse({
      username: "joao",
      full_name: "João",
      email: "j@x.com",
      role: "colaborador",
      password: "1234567",
    });
    expect(r.success).toBe(false);
  });
});

describe("datas", () => {
  it("formata em dd/MM/yyyy HH:mm no horário de Brasília", () => {
    expect(formatDateTimeBR("2026-01-15T13:05:00Z")).toBe("15/01/2026 10:05");
  });
});
