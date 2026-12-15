import { describe, it, expect } from "vitest";
import {
  lerCor,
  paraHex,
  luminancia,
  contraste,
  textoEmCima,
  ajustarAteContrastar,
  variaveisDaMarca,
  normMarca,
  MARCA_PADRAO,
  CORES_SUGERIDAS,
} from "@/lib/marca";

describe("leitura de cor", () => {
  it("aceita #RRGGBB", () => {
    expect(lerCor("#101A38")).toEqual({ r: 0x10, g: 0x1a, b: 0x38 });
  });

  it("aceita #RGB curto", () => {
    expect(lerCor("#fff")).toEqual({ r: 255, g: 255, b: 255 });
  });

  it("aceita sem o cerquilha", () => {
    expect(lerCor("E6004C")).toEqual({ r: 0xe6, g: 0x00, b: 0x4c });
  });

  it("recusa o que não é cor", () => {
    expect(lerCor("azul")).toBeNull();
    expect(lerCor("#12345")).toBeNull();
    expect(lerCor(null)).toBeNull();
    expect(lerCor("")).toBeNull();
  });

  it("volta no formato #RRGGBB em maiúsculas", () => {
    expect(paraHex({ r: 16, g: 26, b: 56 })).toBe("#101A38");
  });
});

describe("contraste", () => {
  it("preto no branco é o máximo", () => {
    expect(contraste({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 0);
  });

  it("a mesma cor dá 1", () => {
    const c = { r: 47, g: 73, b: 224 };
    expect(contraste(c, c)).toBeCloseTo(1, 5);
  });

  it("texto em fundo claro fica escuro", () => {
    expect(textoEmCima({ r: 245, g: 165, b: 36 })).toBe("#161622"); // laranja
    expect(textoEmCima({ r: 255, g: 255, b: 255 })).toBe("#161622"); // branco
  });

  it("texto em fundo escuro fica branco", () => {
    expect(textoEmCima({ r: 16, g: 26, b: 56 })).toBe("#FFFFFF"); // marinho
    expect(textoEmCima({ r: 0, g: 0, b: 0 })).toBe("#FFFFFF"); // preto
  });

  it("todo texto escolhido dá contraste mínimo de 3", () => {
    // nenhuma cor sugerida pode gerar botão ilegível
    for (const c of CORES_SUGERIDAS) {
      const base = lerCor(c.valor)!;
      const texto = lerCor(textoEmCima(base))!;
      expect(contraste(base, texto)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("ajuste até contrastar", () => {
  it("clareia cor escura sobre fundo escuro", () => {
    const escuro = { r: 22, g: 22, b: 34 };
    const fundo = { r: 17, g: 18, b: 26 };
    expect(contraste(escuro, fundo)).toBeLessThan(3);
    const ajustada = ajustarAteContrastar(escuro, fundo, 3.2);
    expect(contraste(ajustada, fundo)).toBeGreaterThanOrEqual(3.1);
  });

  it("não estraga cor que já contrasta", () => {
    const amarelo = { r: 245, g: 165, b: 36 };
    const fundo = { r: 17, g: 18, b: 26 };
    expect(ajustarAteContrastar(amarelo, fundo, 3.2)).toEqual(amarelo);
  });

  it("escurece cor clara sobre fundo claro", () => {
    const amarelo = { r: 245, g: 165, b: 36 };
    const fundo = { r: 244, g: 246, b: 251 };
    const ajustada = ajustarAteContrastar(amarelo, fundo, 4.5);
    expect(luminancia(ajustada)).toBeLessThan(luminancia(amarelo));
  });
});

describe("variáveis da marca", () => {
  it("tema claro usa a cor exata escolhida", () => {
    const v = variaveisDaMarca({ ...MARCA_PADRAO, cor_primaria: "#E6004C" });
    expect(v.claro["--primary"]).toBe("#E6004C");
    expect(v.claro["--primary-foreground"]).toBe("#FFFFFF");
  });

  it("tema escuro clareia cor escura para o botão aparecer", () => {
    const v = variaveisDaMarca({ ...MARCA_PADRAO, cor_primaria: "#161622" });
    const fundo = { r: 0x11, g: 0x12, b: 0x1a };
    const primaria = lerCor(v.escuro["--primary"]!)!;
    expect(contraste(primaria, fundo)).toBeGreaterThanOrEqual(3.1);
  });

  it("menu com cor clara não vira uma barra branca no tema escuro", () => {
    const v = variaveisDaMarca({ ...MARCA_PADRAO, cor_menu: "#F5A524" });
    expect(luminancia(lerCor(v.escuro["--sidebar"]!)!)).toBeLessThan(0.3);
  });

  it("sempre devolve as variáveis que o app usa", () => {
    const v = variaveisDaMarca(MARCA_PADRAO);
    for (const chave of ["--primary", "--primary-foreground", "--sidebar", "--sidebar-foreground"]) {
      expect(v.claro[chave]).toBeTruthy();
      expect(v.escuro[chave]).toBeTruthy();
    }
  });

  it("cor inválida cai no padrão em vez de quebrar a tela", () => {
    const v = variaveisDaMarca({ ...MARCA_PADRAO, cor_primaria: "chute" });
    expect(v.claro["--primary"]).toBe(MARCA_PADRAO.cor_primaria);
  });
});

describe("normMarca", () => {
  it("completa o que falta com o padrão", () => {
    const m = normMarca({ nome_fantasia: "CarBlock" });
    expect(m.nome_fantasia).toBe("CarBlock");
    expect(m.cor_primaria).toBe(MARCA_PADRAO.cor_primaria);
    expect(m.logo_interno).toBeNull();
  });

  it("ignora cor fora do formato", () => {
    const m = normMarca({ cor_primaria: "vermelho" });
    expect(m.cor_primaria).toBe(MARCA_PADRAO.cor_primaria);
  });

  it("normaliza cor válida em maiúsculas", () => {
    expect(normMarca({ cor_primaria: "#e6004c" }).cor_primaria).toBe("#E6004C");
  });

  it("nome vazio volta ao padrão", () => {
    expect(normMarca({ nome_fantasia: "   " }).nome_fantasia).toBe(MARCA_PADRAO.nome_fantasia);
  });

  it("corta nome comprido demais", () => {
    const m = normMarca({ nome_fantasia: "a".repeat(200) });
    expect(m.nome_fantasia.length).toBe(60);
  });

  it("não aceita null geral", () => {
    expect(normMarca(null)).toEqual(MARCA_PADRAO);
  });
});
