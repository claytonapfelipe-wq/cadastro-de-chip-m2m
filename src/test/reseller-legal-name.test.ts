import { describe, it, expect } from "vitest";
import { resellerSchema, saveResellerSchema } from "@/lib/reseller-contracts";

const bandas = [400, 300, 250, 220, 200, 170];

const base = {
  active: true,
  band_cents: bandas,
  minimum_cents: 20000,
  chip_unit_cents: 0,
};

describe("razão social e nome fantasia", () => {
  it("aceita só a razão social", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "Rastreio Sul Tecnologia LTDA",
      trade_name: "",
    });
    expect(d.success).toBe(true);
  });

  it("aceita só o nome fantasia", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "",
      trade_name: "Rastreio Sul",
    });
    expect(d.success).toBe(true);
  });

  it("aceita os dois", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "Rastreio Sul Tecnologia LTDA",
      trade_name: "Rastreio Sul",
    });
    expect(d.success).toBe(true);
  });

  it("recusa quando não vem nenhum dos dois", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "",
      trade_name: "",
    });
    expect(d.success).toBe(false);
    if (!d.success) {
      expect(d.error.issues[0]?.message).toMatch(/razão social ou o nome fantasia/i);
    }
  });

  it("recusa razão social com um caractere", () => {
    const d = resellerSchema.safeParse({ ...base, legal_name: "A", trade_name: "" });
    expect(d.success).toBe(false);
  });

  it("recusa nome fantasia com um caractere", () => {
    const d = resellerSchema.safeParse({ ...base, legal_name: "", trade_name: "B" });
    expect(d.success).toBe(false);
  });

  it("recusa razão social acima de 150 caracteres", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "x".repeat(151),
      trade_name: "",
    });
    expect(d.success).toBe(false);
  });

  it("recusa nome fantasia acima de 120 caracteres", () => {
    const d = resellerSchema.safeParse({
      ...base,
      legal_name: "",
      trade_name: "x".repeat(121),
    });
    expect(d.success).toBe(false);
  });

  it("continua exigindo as seis faixas para ativar", () => {
    const d = saveResellerSchema.safeParse({
      id: null,
      revision: 0,
      data: {
        ...base,
        band_cents: [],
        legal_name: "",
        trade_name: "Rastreio Sul",
      },
    });
    expect(d.success).toBe(false);
  });

  it("deixa cadastrar inativo sem as faixas, desde que tenha nome", () => {
    const d = saveResellerSchema.safeParse({
      id: null,
      revision: 0,
      data: {
        ...base,
        active: false,
        band_cents: [],
        legal_name: "Empresa ME",
        trade_name: "",
      },
    });
    expect(d.success).toBe(true);
  });
});
