import { describe, it, expect } from "vitest";
import { assignmentSchema } from "@/lib/customer-rules";

/**
 * Regra do dono (15/12/2026): vincular linha a cliente exige o valor mensal
 * da venda. Sem ele o painel não fecha o lucro.
 *
 * É a ÚNICA trava do sistema — todo o resto continua sem barrar.
 */
const CHIP = "11111111-1111-4111-8111-111111111111";
const CLIENTE = "22222222-2222-4222-8222-222222222222";

const vincular = (extra: Record<string, unknown> = {}) => ({
  chip: CHIP,
  revision: 1,
  expected: null,
  customer: CLIENTE,
  model: "",
  plate: "",
  confirm: true as const,
  ...extra,
});

describe("valor de venda no vínculo", () => {
  it("exige o valor ao vincular uma linha sem venda", () => {
    const r = assignmentSchema.safeParse(vincular());
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.message).toContain("valor mensal da venda");
  });

  it("aceita o valor digitado em reais", () => {
    const r = assignmentSchema.safeParse(vincular({ sale: "29,90" }));
    expect(r.success).toBe(true);
  });

  it("aceita quando a linha JÁ tem valor e o campo vem vazio", () => {
    const r = assignmentSchema.safeParse(vincular({ currentSale: true }));
    expect(r.success).toBe(true);
  });

  it("não exige nada para DESVINCULAR", () => {
    const r = assignmentSchema.safeParse(vincular({ customer: null }));
    expect(r.success).toBe(true);
  });

  it("recusa valor que não é número", () => {
    const r = assignmentSchema.safeParse(vincular({ sale: "abc" }));
    expect(r.success).toBe(false);
  });

  it("continua recusando placa fora do padrão", () => {
    const r = assignmentSchema.safeParse(vincular({ sale: "29,90", plate: "XX99" }));
    expect(r.success).toBe(false);
  });
});
