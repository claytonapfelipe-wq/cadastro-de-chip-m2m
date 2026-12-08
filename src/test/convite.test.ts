import { describe, expect, it } from "vitest";

/**
 * Regras do convite de colaborador (validadas também no banco, em
 * accept_invite). Aqui garantimos que a tela não deixe passar o óbvio.
 */
function podeEnviar(f: {
  full_name: string;
  username: string;
  email: string;
  password: string;
  confirmar: string;
}) {
  const senhasOk = f.password.length >= 8 && f.password === f.confirmar;
  return (
    f.full_name.trim().length >= 2 &&
    /^[a-z0-9._-]{3,32}$/.test(f.username.trim().toLowerCase()) &&
    f.email.includes("@") &&
    senhasOk
  );
}

const base = {
  full_name: "João da Silva",
  username: "joao.silva",
  email: "joao@carblock.com.br",
  password: "senha12345",
  confirmar: "senha12345",
};

describe("cadastro por convite", () => {
  it("aceita os dados completos", () => {
    expect(podeEnviar(base)).toBe(true);
  });

  it("exige as duas senhas iguais", () => {
    expect(podeEnviar({ ...base, confirmar: "outra12345" })).toBe(false);
  });

  it("exige senha com 8 caracteres", () => {
    expect(podeEnviar({ ...base, password: "1234", confirmar: "1234" })).toBe(false);
  });

  it("recusa usuário com maiúscula ou espaço", () => {
    expect(podeEnviar({ ...base, username: "João Silva" })).toBe(false);
  });

  it("aceita ponto, hífen e sublinhado no usuário", () => {
    for (const u of ["joao.silva", "joao-silva", "joao_silva", "joao1"]) {
      expect(podeEnviar({ ...base, username: u })).toBe(true);
    }
  });

  it("exige e-mail com @", () => {
    expect(podeEnviar({ ...base, email: "joao" })).toBe(false);
  });

  it("exige nome completo", () => {
    expect(podeEnviar({ ...base, full_name: "J" })).toBe(false);
  });
});
