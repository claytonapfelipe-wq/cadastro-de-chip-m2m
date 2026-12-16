import { describe, expect, it } from "vitest";
import { iniciaisDe } from "@/components/app/MenuDoUsuario";

/**
 * Avatar do menu do usuário (16/12/2026)
 *
 * As iniciais aparecem na barra superior e na gaveta; a regra mora em um lugar
 * só para os dois não divergirem.
 */
describe("iniciais do avatar", () => {
  it("usa o primeiro e o último nome", () => {
    expect(iniciaisDe("Clayton Aparecido Felipe")).toBe("CF");
  });

  it("ignora de, da, do", () => {
    expect(iniciaisDe("Jose Adriano Da silva")).toBe("JS");
    expect(iniciaisDe("Ana Paula de Souza")).toBe("AS");
  });

  it("nome de uma palavra mostra uma letra (como sempre foi no app)", () => {
    expect(iniciaisDe("Suellyn")).toBe("S");
  });

  it("sem nome não quebra", () => {
    expect(iniciaisDe("")).toBe("CB");
    expect(iniciaisDe("   ")).toBe("CB");
  });
});
