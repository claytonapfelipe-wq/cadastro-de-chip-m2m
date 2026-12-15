import { describe, it, expect } from "vitest";

/**
 * Regra do "sugerido comprar", espelhando a que está no banco
 * (stock_board). Ela já esteve errada: sugeria 17 quando faltavam 7.
 */
function sugestao(estoque: number, minimo: number): number {
  if (minimo <= 0) return 0; // sem mínimo não há alvo de reposição
  const falta = Math.max(minimo - estoque, 0);
  return Math.max(minimo + Math.ceil(minimo / 2) - estoque, falta, 0);
}

describe("sugestão de compra", () => {
  it("repõe o mínimo com folga de metade", () => {
    expect(sugestao(3, 10)).toBe(12); // Claro Federal: falta 7, comprar 12
    expect(sugestao(9, 10)).toBe(6); // Tim Federal: falta 1, comprar 6
    expect(sugestao(0, 10)).toBe(15); // zerado: comprar 15
  });

  it("nunca sugere menos do que a falta", () => {
    for (const [est, min] of [
      [0, 10],
      [3, 10],
      [9, 10],
      [1, 5],
      [0, 1],
    ] as const) {
      const falta = Math.max(min - est, 0);
      expect(sugestao(est, min)).toBeGreaterThanOrEqual(falta);
    }
  });

  it("não infla: nunca passa de 1,5x o mínimo", () => {
    for (const [est, min] of [
      [0, 10],
      [3, 10],
      [9, 10],
      [0, 5],
      [0, 100],
    ] as const) {
      expect(sugestao(est, min)).toBeLessThanOrEqual(min + Math.ceil(min / 2));
    }
  });

  it("com estoque na metade da folga ou mais, não sugere nada", () => {
    // alvo = mínimo + metade; com estoque igual ao mínimo ainda sobra a folga
    expect(sugestao(20, 10)).toBe(0);
    expect(sugestao(15, 10)).toBe(0); // já no alvo
    expect(sugestao(10, 10)).toBe(5); // no mínimo, mas sem a folga
  });

  it("sem mínimo definido não sugere nada", () => {
    expect(sugestao(0, 0)).toBe(0);
    expect(sugestao(5, 0)).toBe(0);
  });

  it("reproduz o caso que o dono viu na tela", () => {
    // "Falta 7 para o mínimo · sugerido comprar 17" estava errado
    expect(sugestao(3, 10)).not.toBe(17);
    expect(sugestao(3, 10)).toBe(12);
  });
});
