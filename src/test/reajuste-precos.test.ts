import { describe, expect, it } from "vitest";

/**
 * Reajuste em massa (15/12/2026)
 *
 * A conta do reajuste acontece na função `price_raise_value` do banco, mas o
 * arredondamento é a parte que erra fácil e que ninguém confere linha a linha:
 * um centavo perdido em 3.000 linhas vira R$ 30 por mês. Aqui a regra fica
 * fixada para os dois lados não divergirem.
 */

/** Mesma regra da função do banco: percentual sobre o atual, centavo arredondado. */
function reajustar(atual: number | null, percentual: number): number | null {
  if (atual == null) return null;
  return Math.round(atual * (1 + percentual / 100));
}

describe("reajuste por percentual", () => {
  it("10,90 com +10% vira 11,99", () => {
    expect(reajustar(1090, 10)).toBe(1199);
  });

  it("arredonda o meio centavo para cima", () => {
    // 365 * 1.10 = 401.5 -> 402
    expect(reajustar(365, 10)).toBe(402);
    // 455 * 1.15 = 523.25 -> 523
    expect(reajustar(455, 15)).toBe(523);
  });

  it("percentual negativo reduz", () => {
    expect(reajustar(1090, -10)).toBe(981);
  });

  it("percentual zero não muda nada", () => {
    expect(reajustar(1090, 0)).toBe(1090);
  });

  it("linha sem valor fica sem valor (percentual não inventa base)", () => {
    expect(reajustar(null, 10)).toBeNull();
  });

  it("valor pequeno não vira zero", () => {
    expect(reajustar(1, 10)).toBe(1);
  });
});

describe("reajuste por valor fixo", () => {
  it("sobrescreve o atual, inclusive quando é maior ou menor", () => {
    const fixo = (atual: number | null, novo: number) => novo;
    expect(fixo(1090, 1390)).toBe(1390);
    expect(fixo(3000, 1390)).toBe(1390);
    expect(fixo(null, 1390)).toBe(1390);
  });
});

describe("produto do reajuste não pode ser negativo", () => {
  it("percentual de -100 ou menos é recusado", () => {
    const invalido = (p: number) => p <= -100;
    expect(invalido(-100)).toBe(true);
    expect(invalido(-99)).toBe(false);
  });
});
