import { describe, it, expect } from "vitest";
import { cyclePhase, cyclePhaseLabel, generateInvoiceSchema, markPaidSchema } from "@/lib/reseller-contracts";

// Datas no fuso de Brasília: construídas com horário de meio-dia UTC.
const em = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("fase do ciclo mensal", () => {
  it("antes do dia 8: fora do período de contagem", () => {
    expect(cyclePhase("2026-12", em("2026-12-07"))).toBe("antes");
    expect(cyclePhase("2026-12", em("2026-12-01"))).toBe("antes");
  });

  it("dia 8 abre a contagem", () => {
    expect(cyclePhase("2026-12", em("2026-12-08"))).toBe("contagem");
  });

  it("durante a contagem, até o dia 15", () => {
    expect(cyclePhase("2026-12", em("2026-12-12"))).toBe("contagem");
    expect(cyclePhase("2026-12", em("2026-12-15"))).toBe("contagem");
  });

  it("depois do dia 15 e antes do 25: fase de fechamento", () => {
    expect(cyclePhase("2026-12", em("2026-12-16"))).toBe("fechamento");
    expect(cyclePhase("2026-12", em("2026-12-25"))).toBe("fechamento");
  });

  it("depois do dia 25: vencimento passado", () => {
    expect(cyclePhase("2026-12", em("2026-12-26"))).toBe("vencida");
    expect(cyclePhase("2026-12", em("2027-02-01"))).toBe("vencida");
  });

  it("todo mês tem as três datas, inclusive fevereiro", () => {
    for (const comp of ["2026-01", "2026-02", "2026-04", "2026-12", "2027-01"]) {
      expect(cyclePhase(comp, em(`${comp}-08`))).toBe("contagem");
      expect(cyclePhase(comp, em(`${comp}-15`))).toBe("contagem");
      expect(cyclePhase(comp, em(`${comp}-20`))).toBe("fechamento");
    }
  });

  it("tem rótulo para cada fase", () => {
    for (const fase of ["antes", "contagem", "fechamento", "vencida"] as const) {
      expect(cyclePhaseLabel[fase]).toBeTruthy();
    }
  });
});

describe("fatura", () => {
  it("exige competência no formato AAAA-MM", () => {
    expect(
      generateInvoiceSchema.safeParse({
        reseller: "11111111-1111-4111-8111-111111111111",
        competence: "2026-12",
      }).success,
    ).toBe(true);
    expect(
      generateInvoiceSchema.safeParse({
        reseller: "11111111-1111-4111-8111-111111111111",
        competence: "12-2026",
      }).success,
    ).toBe(false);
  });

  it("pagamento aceita valor nulo (usa o total da fatura)", () => {
    const d = markPaidSchema.safeParse({
      invoice: "22222222-2222-4222-8222-222222222222",
      paid_cents: null,
    });
    expect(d.success).toBe(true);
  });

  it("pagamento recusa valor negativo", () => {
    const d = markPaidSchema.safeParse({
      invoice: "22222222-2222-4222-8222-222222222222",
      paid_cents: -100,
    });
    expect(d.success).toBe(false);
  });
});
