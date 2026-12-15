import { describe, it, expect } from "vitest";
import { parseMoney, moneyToInput, formatMoney } from "@/lib/money";

describe("parseMoney", () => {
  it("lê o jeito que a pessoa digita", () => {
    expect(parseMoney("29,90")).toBe(2990);
    expect(parseMoney("29.90")).toBe(2990);
    expect(parseMoney("R$ 29,90")).toBe(2990);
    expect(parseMoney("1.234,56")).toBe(123456);
    expect(parseMoney("29")).toBe(2900);
    expect(parseMoney("0,05")).toBe(5);
  });

  it("trata milhar sem decimal", () => {
    expect(parseMoney("1.234")).toBe(123400);
  });

  it("vazio é vazio, lixo é inválido", () => {
    expect(parseMoney("")).toBe(null);
    expect(parseMoney("   ")).toBe(null);
    expect(parseMoney(null)).toBe(null);
    expect(parseMoney("abc")).toBe("invalido");
    expect(parseMoney("R$")).toBe("invalido");
  });

  it("recusa negativo", () => {
    expect(parseMoney("-10")).toBe("invalido");
  });

  it("ida e volta fecha", () => {
    expect(moneyToInput(2990)).toBe("29,90");
    expect(parseMoney(moneyToInput(123456))).toBe(123456);
  });

  it("formata para a tela", () => {
    expect(formatMoney(2990)).toContain("29,90");
    expect(formatMoney(299000)).toContain("2.990,00");
    expect(formatMoney(null)).toContain("0,00");
  });
});
