import { describe, expect, it } from "vitest";
import { smtpFormSchema } from "@/lib/api/settings.functions";

const base = {
  host: "smtp.hostinger.com",
  port: 465,
  secure: true,
  user: "financeiro@carblock.com.br",
  from: "financeiro@carblock.com.br",
  from_name: "CarBlock Rastreadores - Financeiro",
  active: true,
};

describe("formulário de e-mail", () => {
  it("aceita a configuração da Hostinger", () => {
    const f = smtpFormSchema.parse(base);
    expect(f.port).toBe(465);
    expect(f.secure).toBe(true);
  });

  it("aceita porta em texto (o campo digita número)", () => {
    expect(smtpFormSchema.parse({ ...base, port: "587" }).port).toBe(587);
  });

  it("recusa porta fora da faixa", () => {
    expect(() => smtpFormSchema.parse({ ...base, port: 0 })).toThrow();
    expect(() => smtpFormSchema.parse({ ...base, port: 70000 })).toThrow();
  });

  it("recusa usuário que não é e-mail", () => {
    expect(() => smtpFormSchema.parse({ ...base, user: "financeiro" })).toThrow();
  });

  it("exige servidor", () => {
    expect(() => smtpFormSchema.parse({ ...base, host: "" })).toThrow();
  });

  it("senha em branco é aceita: mantém a atual", () => {
    const f = smtpFormSchema.parse({ ...base, password: "" });
    expect(f.password).toBe("");
  });
});
