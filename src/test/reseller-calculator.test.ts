import { describe, expect, it } from "vitest";
import {
  ADDITIONAL_SERVICES,
  BAND_LABELS,
  CHARGE_CATALOG,
  DEFAULT_BAND_CENTS,
  MINIMUM_CENTS,
  MODULE_CATALOG,
  assertContractReady,
  calculateReseller,
  defaultChargeItems,
  formatBRL,
} from "@/lib/reseller-calculator";

// Valores ilustrativos do dono: até 50 R$4,00 | 51–100 R$3,00 | 101–200 R$2,50
//                                 201–500 R$2,20 | 501–800 R$2,00 | 801+ R$1,70
const BANDS = [400, 360, 320, 280, 240, 220, 200, 170];

const calc = (vehicles: number, extra: Record<string, unknown> = {}) =>
  calculateReseller({ vehicles, bandCents: BANDS, ...extra });

const contratar = (keys: string[]) =>
  defaultChargeItems().map((item) => (keys.includes(item.key) ? { ...item, quantity: 1 } : item));

describe("mínimo mensal de R$200", () => {
  it("cobra o mínimo quando o cálculo fica abaixo", () => {
    for (const vehicles of [0, 10, 30, 49]) {
      const r = calc(vehicles);
      expect(r.minimumApplied).toBe(true);
      expect(r.totalCents).toBe(MINIMUM_CENTS);
    }
  });

  it("não aplica o mínimo a partir de 50 veículos", () => {
    expect(calc(50).minimumApplied).toBe(false);
    expect(calc(50).totalCents).toBe(20_000);
  });
});

describe("cálculo progressivo por faixa", () => {
  it("quebra a quantidade nas oito faixas corretas", () => {
    const r = calc(1000);
    // 50 | 30 (51-80) | 20 (81-100) | 50 (101-150) | 50 (151-200) | 300 (201-500) | 300 (501-800) | 200
    expect(r.bands.map((b) => b.vehiclesInBand)).toEqual([50, 30, 20, 50, 50, 300, 300, 200]);
    expect(r.bands.map((b) => b.label)).toEqual([...BAND_LABELS]);
    expect(r.vehiclesSubtotalCents).toBe(223200);
  });

  it("o veículo novo custa o valor da faixa em que entrou", () => {
    // de 50 para 51 o veículo cai na faixa 51-80
    expect(calc(51).totalCents - calc(50).totalCents).toBe(360);
  });

  it("reproduz o cenário do dono: 800 veículos + 30 novos a R$1,70", () => {
    const antes = calc(800).totalCents;
    const depois = calc(830).totalCents;
    expect((depois - antes) / 30).toBe(170);
  });

  it("acompanha a quantidade informada, para cima e para baixo", () => {
    expect(calc(900).totalCents).toBeGreaterThan(calc(800).totalCents);
    expect(calc(700).totalCents).toBeLessThan(calc(800).totalCents);
  });

  it("nunca reduz a mensalidade quando o revendedor cresce", () => {
    let anterior = 0;
    for (let vehicles = 0; vehicles <= 2000; vehicles++) {
      const total = calc(vehicles).totalCents;
      expect(total).toBeGreaterThanOrEqual(anterior);
      anterior = total;
    }
  });
});

describe("módulos e serviços adicionais", () => {
  it("módulos são financeiro e notas fiscais", () => {
    expect(MODULE_CATALOG.map((m) => m.label)).toEqual(["Financeiro", "Notas fiscais"]);
  });

  it("serviços adicionais são manutenção, sem chip", () => {
    expect(ADDITIONAL_SERVICES.map((s) => s.label)).toEqual([
      "Atualização mensal do sistema",
      "Aplicativos e plataformas",
      "Cancelamentos",
      "Ativação",
    ]);
    expect(ADDITIONAL_SERVICES.map((s) => s.label)).not.toContain("Chip M2M");
  });

  it("chip não é módulo nem serviço adicional", () => {
    expect(CHARGE_CATALOG.map((c) => c.label)).not.toContain("Chip M2M");
  });

  it("separa o total de módulos do total de serviços", () => {
    const r = calc(100, { charges: contratar(["financeiro", "aplicativos"]) });
    expect(r.modulesCents).toBe(5000);
    expect(r.servicesCents).toBe(2000);
  });

  it("soma módulos e serviços ao valor dos veículos", () => {
    const r = calc(100, { charges: contratar(["financeiro", "notas_fiscais", "aplicativos"]) });
    expect(r.vehiclesBilledCents).toBe(37_200);
    expect(r.totalCents).toBe(37_200 + 5000 + 3000 + 2000);
  });

  it("módulo não contratado (quantidade 0) não entra", () => {
    const r = calc(100, { charges: defaultChargeItems() });
    expect(r.chargeBreakdown).toHaveLength(0);
    expect(r.totalCents).toBe(37_200);
  });
});

describe("chip M2M cobrado por unidade", () => {
  it("multiplica o valor unitário pela quantidade de chips", () => {
    const r = calc(100, { chipUnitCents: 1500, chipCount: 40 });
    expect(r.chipsCents).toBe(40 * 1500);
    expect(r.totalCents).toBe(37_200 + 60_000);
  });

  it("sem chips no mês, não cobra chip", () => {
    const r = calc(100, { chipUnitCents: 1500, chipCount: 0 });
    expect(r.chipsCents).toBe(0);
  });

  it("o chip entra separado e depois soma no total", () => {
    const r = calc(50, {
      chipUnitCents: 1500,
      chipCount: 10,
      charges: contratar(["financeiro"]),
    });
    expect(r.vehiclesBilledCents).toBe(20_000);
    expect(r.modulesCents).toBe(5000);
    expect(r.chipsCents).toBe(15_000);
    expect(r.totalCents).toBe(40_000);
  });
});

describe("extras e desconto", () => {
  it("aplica desconto sobre o total", () => {
    expect(calc(100, { discountCents: 5000 }).totalCents).toBe(32_200);
  });

  it("não deixa o total negativo", () => {
    const r = calc(0, { discountCents: 99_999 });
    expect(r.totalCents).toBe(0);
    expect(r.discountClipped).toBe(true);
  });
});

describe("valores por revendedor", () => {
  it("respeita a tabela específica de cada um", () => {
    const antigo = calculateReseller({ vehicles: 100, bandCents: Array(8).fill(170) });
    const novo = calculateReseller({
      vehicles: 100,
      bandCents: [400, 350, 320, 270, 250, 220, 200, 170],
    });
    // 50 x 1,70 + 30 x 1,70 + 20 x 1,70 = 100 x 1,70
    expect(antigo.vehiclesSubtotalCents).toBe(17_000);
    // 50 x 4,00 + 30 x 3,50 + 20 x 3,20
    expect(novo.vehiclesSubtotalCents).toBe(20_000 + 10_500 + 6_400);
  });

  it("aceita faixa zerada como cortesia", () => {
    const r = calculateReseller({ vehicles: 30, bandCents: Array(8).fill(0), minimumCents: 0 });
    expect(r.totalCents).toBe(0);
  });
});

describe("ativação exige a calculadora preenchida", () => {
  it("recusa ativar sem as oito faixas", () => {
    const check = assertContractReady({ bandCents: [400, 350] });
    expect(check.ready).toBe(false);
  });

  it("aceita com as oito faixas", () => {
    const check = assertContractReady({ bandCents: BANDS });
    expect(check.ready).toBe(true);
  });

  it("tem oito valores padrão", () => {
    expect(DEFAULT_BAND_CENTS).toHaveLength(8);
  });
});

describe("formatação", () => {
  it("mostra em reais", () => {
    expect(formatBRL(20_000)).toContain("200");
    expect(formatBRL(170)).toContain("1,70");
  });
});
