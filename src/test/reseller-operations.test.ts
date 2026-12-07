import { describe, it, expect } from "vitest";
import {
  computeLateCharges,
  movementSchema,
  setChipsSchema,
  saveChargesSchema,
} from "@/lib/reseller-contracts";

describe("encargos por atraso", () => {
  it("não cobra nada dentro do prazo", () => {
    const r = computeLateCharges(100000, 0, 2, 1);
    expect(r.fine_cents).toBe(0);
    expect(r.interest_cents).toBe(0);
    expect(r.total_cents).toBe(100000);
  });

  it("cobra multa uma vez e juros de um mês cheio", () => {
    const r = computeLateCharges(100000, 30, 2, 1);
    expect(r.fine_cents).toBe(2000);
    expect(r.interest_cents).toBe(1000);
    expect(r.total_cents).toBe(103000);
  });

  it("juros são proporcionais aos dias (15 dias = meio mês)", () => {
    const r = computeLateCharges(100000, 15, 2, 1);
    expect(r.interest_cents).toBe(500);
    // multa não muda com os dias
    expect(r.fine_cents).toBe(2000);
  });

  it("juros continuam crescendo no segundo mês", () => {
    const r = computeLateCharges(100000, 60, 2, 1);
    expect(r.interest_cents).toBe(2000);
    expect(r.fine_cents).toBe(2000);
  });

  it("multa e juros zerados não geram encargo", () => {
    const r = computeLateCharges(50000, 10, 0, 0);
    expect(r.total_cents).toBe(50000);
  });

  it("arredonda para o centavo mais próximo", () => {
    // 3333 * 1% = 33,33 -> 33
    const r = computeLateCharges(3333, 30, 0, 1);
    expect(r.interest_cents).toBe(33);
  });

  it("dias negativos são tratados como zero", () => {
    const r = computeLateCharges(100000, -5, 2, 1);
    expect(r.days_late).toBe(0);
    expect(r.total_cents).toBe(100000);
  });
});

describe("movimentação de veículos", () => {
  const base = {
    reseller: "11111111-1111-4111-8111-111111111111",
    competence: "2026-12",
    kind: "entrada" as const,
    quantity: 20,
  };

  it("aceita entrada de 20", () => {
    expect(movementSchema.safeParse(base).success).toBe(true);
  });

  it("aceita saída de 5", () => {
    expect(movementSchema.safeParse({ ...base, kind: "saida", quantity: 5 }).success).toBe(true);
  });

  it("recusa quantidade zero", () => {
    expect(movementSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false);
  });

  it("recusa quantidade fracionada", () => {
    expect(movementSchema.safeParse({ ...base, quantity: 1.5 }).success).toBe(false);
  });

  it("recusa tipo de movimento inválido", () => {
    expect(movementSchema.safeParse({ ...base, kind: "troca" }).success).toBe(false);
  });

  it("recusa competência fora do formato", () => {
    expect(movementSchema.safeParse({ ...base, competence: "12-2026" }).success).toBe(false);
    expect(movementSchema.safeParse({ ...base, competence: "2026-13" }).success).toBe(false);
  });
});

describe("vínculo de chips", () => {
  const chip = "22222222-2222-4222-8222-222222222222";
  const rev = "11111111-1111-4111-8111-111111111111";

  it("exige ao menos um chip", () => {
    expect(setChipsSchema.safeParse({ reseller: rev, chips: [], vinculo: true }).success).toBe(
      false,
    );
  });

  it("aceita lista com um chip", () => {
    expect(
      setChipsSchema.safeParse({ reseller: rev, chips: [chip], vinculo: true }).success,
    ).toBe(true);
  });

  it("recusa mais de 500 chips por vez", () => {
    const muitos = Array.from({ length: 501 }, () => chip);
    expect(setChipsSchema.safeParse({ reseller: rev, chips: muitos, vinculo: true }).success).toBe(
      false,
    );
  });
});

describe("serviços adicionais", () => {
  const rev = "11111111-1111-4111-8111-111111111111";

  it("aceita módulo contratado", () => {
    const d = saveChargesSchema.safeParse({
      reseller: rev,
      items: [
        { key: "financeiro", label: "Financeiro", kind: "modulo", quantity: 1, unit_cents: 5000 },
      ],
    });
    expect(d.success).toBe(true);
  });

  it("aceita quantidade zero, que significa não cobrado", () => {
    const d = saveChargesSchema.safeParse({
      reseller: rev,
      items: [
        { key: "financeiro", label: "Financeiro", kind: "modulo", quantity: 0, unit_cents: 5000 },
      ],
    });
    expect(d.success).toBe(true);
  });

  it("recusa tipo de serviço inválido", () => {
    const d = saveChargesSchema.safeParse({
      reseller: rev,
      items: [{ key: "x", label: "X", kind: "outro", quantity: 1, unit_cents: 100 }],
    });
    expect(d.success).toBe(false);
  });
});
