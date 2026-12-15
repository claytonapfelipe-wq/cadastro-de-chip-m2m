import { describe, it, expect } from "vitest";
import { plural } from "@/lib/utils";

describe("plural", () => {
  it("usa o singular com 1", () => {
    expect(plural(1, "linha")).toBe("1 linha");
  });

  it("usa o plural com 2 ou mais", () => {
    expect(plural(2, "linha")).toBe("2 linhas");
    expect(plural(131, "chip")).toBe("131 chips");
  });

  it("com 0 usa o plural por padrão", () => {
    expect(plural(0, "linha")).toBe("0 linhas");
  });

  it("aceita forma de zero quando informada", () => {
    expect(plural(0, "linha", "linhas", "nenhuma linha")).toBe("nenhuma linha");
  });

  it("aceita plural irregular", () => {
    expect(plural(1, "colaborador", "colaboradores")).toBe("1 colaborador");
    expect(plural(3, "colaborador", "colaboradores")).toBe("3 colaboradores");
  });

  it("aceita plural de duas palavras", () => {
    expect(plural(1, "linha enviada", "linhas enviadas")).toBe("1 linha enviada");
    expect(plural(5, "linha enviada", "linhas enviadas")).toBe("5 linhas enviadas");
  });

  it("formata milhar em português", () => {
    expect(plural(3439, "chip")).toBe("3.439 chips");
  });

  it("trata nulo e indefinido como zero", () => {
    expect(plural(null, "linha")).toBe("0 linhas");
    expect(plural(undefined, "linha")).toBe("0 linhas");
  });
});
