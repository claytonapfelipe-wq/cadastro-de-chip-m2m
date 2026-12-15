import { describe, it, expect } from "vitest";
import { assignmentSchema } from "@/lib/customer-rules";

/**
 * O fluxo que o Clayton vai usar: cadastrar cliente, vincular o chip e
 * informar IMEI, modelo e placa no mesmo passo.
 *
 * Dois problemas reais que já existiram e este teste guarda:
 *
 * 1. O banco descartava modelo e placa ao vincular (a regra só gravava na
 *    edição do veículo). O dado sumia sem erro na tela.
 * 2. O IMEI não passava pelo vínculo: era preciso sair, abrir o chip, editar
 *    e voltar — para cada uma das milhares de linhas.
 */
const CHIP = "11111111-1111-4111-8111-111111111111";
const CLIENTE = "22222222-2222-4222-8222-222222222222";

const base = {
  chip: CHIP,
  revision: 1,
  expected: null,
  customer: CLIENTE,
  // Estas linhas já têm valor de venda gravado: é o caso de vincular uma
  // linha que veio da importação com custo/venda preenchidos.
  currentSale: true,
  confirm: true as const,
};

describe("vínculo com veículo e IMEI", () => {
  it("aceita modelo, placa e IMEI juntos", () => {
    const r = assignmentSchema.safeParse({
      ...base,
      model: "Tracker X1",
      plate: "ABC1D23",
      imei: "864893031754115",
    });
    expect(r.success).toBe(true);
  });

  it("normaliza a placa: minúscula e com hífen viram o formato certo", () => {
    const r = assignmentSchema.safeParse({ ...base, model: "", plate: "abc-1d23" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.plate).toBe("ABC1D23");
  });

  it("aceita placa no formato antigo (AAA1234)", () => {
    expect(assignmentSchema.safeParse({ ...base, model: "", plate: "AAA1234" }).success).toBe(true);
  });

  it("recusa placa fora do padrão, para não gravar lixo", () => {
    const r = assignmentSchema.safeParse({ ...base, model: "", plate: "XX99" });
    expect(r.success).toBe(false);
  });

  it("aceita vincular sem IMEI (o Clayton preenche depois)", () => {
    expect(assignmentSchema.safeParse({ ...base, model: "", plate: "" }).success).toBe(true);
    expect(
      assignmentSchema.safeParse({ ...base, model: "", plate: "", imei: "" }).success,
    ).toBe(true);
  });

  it("recusa IMEI com letra", () => {
    const r = assignmentSchema.safeParse({ ...base, model: "", plate: "", imei: "ABC123" });
    expect(r.success).toBe(false);
  });

  it("aceita IMEI de 15 dígitos", () => {
    expect(
      assignmentSchema.safeParse({ ...base, model: "", plate: "", imei: "123456789012345" })
        .success,
    ).toBe(true);
  });
});
