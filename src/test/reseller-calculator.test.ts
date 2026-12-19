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

/**
 * Modo de preço dos veículos (16/12/2026, pedido do dono)
 *
 * Chave liga/desliga por revendedor: ligada calcula pelas oito faixas;
 * desligada usa um valor único por placa multiplicado pela quantidade.
 * O mínimo mensal vale como piso nos dois modos.
 */
describe("modo de preço: faixas x valor único por placa", () => {
  const BANDAS_CELSON = [350, 350, 320, 270, 250, 200, 170, 170];

  it("faixas: 142 veículos dão R$ 457,40 (progressivo)", () => {
    const r = calculateReseller({
      vehicles: 142,
      bandCents: BANDAS_CELSON,
      minimumCents: 20000,
      pricingMode: "faixas",
    });
    // 50×3,50 + 30×3,50 + 20×3,20 + 42×2,70
    expect(r.vehiclesSubtotalCents).toBe(45740);
    expect(r.bands).toHaveLength(4);
    expect(r.pricingMode).toBe("faixas");
  });

  it("valor único: 142 veículos a R$ 3,50 dão R$ 497,00", () => {
    const r = calculateReseller({
      vehicles: 142,
      bandCents: BANDAS_CELSON,
      minimumCents: 20000,
      pricingMode: "unitario",
      vehicleUnitCents: 350,
    });
    expect(r.vehiclesSubtotalCents).toBe(49700);
    // no modo unitário não existe faixa aplicada
    expect(r.bands).toEqual([]);
  });

  it("valor único com o mesmo número sai igual ou mais caro que as faixas", () => {
    const faixas = calculateReseller({ vehicles: 500, bandCents: BANDAS_CELSON });
    const unit = calculateReseller({
      vehicles: 500,
      bandCents: BANDAS_CELSON,
      pricingMode: "unitario",
      vehicleUnitCents: 350,
    });
    expect(unit.vehiclesSubtotalCents).toBeGreaterThanOrEqual(faixas.vehiclesSubtotalCents);
  });

  it("mínimo mensal continua valendo como piso no modo unitário", () => {
    const r = calculateReseller({
      vehicles: 10,
      bandCents: BANDAS_CELSON,
      minimumCents: 20000,
      pricingMode: "unitario",
      vehicleUnitCents: 350,
    });
    expect(r.vehiclesSubtotalCents).toBe(3500);
    expect(r.minimumApplied).toBe(true);
    expect(r.vehiclesBilledCents).toBe(20000);
  });

  it("valor único por placa zero não cobra veículo", () => {
    const r = calculateReseller({
      vehicles: 142,
      bandCents: BANDAS_CELSON,
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 0,
    });
    expect(r.vehiclesBilledCents).toBe(0);
  });

  it("chips e serviços não mudam de regra em nenhum dos modos", () => {
    const comum = {
      vehicles: 142,
      bandCents: BANDAS_CELSON,
      chipUnitCents: 1390,
      chipCount: 3,
      charges: [{ key: "financeiro", label: "Financeiro", quantity: 1, unitCents: 5000 }],
    };
    const faixas = calculateReseller({ ...comum, pricingMode: "faixas" });
    const unit = calculateReseller({
      ...comum,
      pricingMode: "unitario",
      vehicleUnitCents: 350,
    });
    expect(faixas.chipsCents).toBe(4170);
    expect(unit.chipsCents).toBe(4170);
    expect(faixas.modulesCents).toBe(5000);
    expect(unit.modulesCents).toBe(5000);
  });

  it("contrato pronto: faixas exige as oito; unitário exige valor maior que zero", () => {
    expect(assertContractReady({ bandCents: BANDAS_CELSON }).ready).toBe(true);
    expect(assertContractReady({ bandCents: [350, 350] }).ready).toBe(false);
    expect(
      assertContractReady({ bandCents: [], pricingMode: "unitario", vehicleUnitCents: 350 }).ready,
    ).toBe(true);
    const semValor = assertContractReady({ bandCents: [], pricingMode: "unitario" });
    expect(semValor.ready).toBe(false);
    if (!semValor.ready) expect(semValor.message).toMatch(/valor único por placa/i);
  });
});

/**
 * A soma do revendedor tem de ser veículos + chips + serviços adicionais
 * (19/12/2026 — o painel esquecia os serviços: mostrava R$ 2.486,40 no Celson
 * enquanto a página dele e a fatura diziam R$ 2.636,40, diferença exata do
 * módulo Financeiro de R$ 150,00).
 */
describe("total do revendedor soma as três parcelas", () => {
  const BANDAS = [350, 350, 320, 270, 250, 200, 170, 170];
  const servicos = [
    { key: "financeiro", label: "Financeiro", quantity: 1, unitCents: 15000 },
  ] as const;

  it("valor único R$ 5,00: 147 placas + 126 chips + Financeiro = R$ 2.636,40", () => {
    const r = calculateReseller({
      vehicles: 147,
      bandCents: BANDS,
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 500,
      chipUnitCents: 1390,
      chipCount: 126,
      charges: servicos.map((s) => ({ ...s })),
    });
    expect(r.vehiclesBilledCents).toBe(73500);
    expect(r.chipsCents).toBe(175140);
    expect(r.modulesCents).toBe(15000);
    // as três parcelas aparecem no total
    expect(r.totalCents).toBe(73500 + 175140 + 15000);
    expect(r.totalCents).toBe(263640);
  });

  it("o total nunca é só veículos + chips quando há serviço contratado", () => {
    const semServico = calculateReseller({
      vehicles: 147,
      bandCents: BANDS,
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 500,
      chipUnitCents: 1390,
      chipCount: 126,
    });
    const comServico = calculateReseller({
      vehicles: 147,
      bandCents: BANDS,
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 500,
      chipUnitCents: 1390,
      chipCount: 126,
      charges: servicos.map((s) => ({ ...s })),
    });
    expect(semServico.totalCents).toBe(248640);
    expect(comServico.totalCents - semServico.totalCents).toBe(15000);
  });

  it("serviço com quantidade zero não entra na conta", () => {
    const r = calculateReseller({
      vehicles: 10,
      bandCents: BANDS,
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 500,
      chipUnitCents: 0,
      chipCount: 0,
      charges: [
        { key: "financeiro", label: "Financeiro", quantity: 0, unitCents: 15000 },
        { key: "notas_fiscais", label: "Notas fiscais", quantity: 2, unitCents: 6000 },
      ],
    });
    // "Notas fiscais" é MÓDULO no catálogo; a linha com quantidade 0 sai da conta
    expect(r.chargeBreakdown).toHaveLength(1);
    expect(r.modulesCents).toBe(12000);
    expect(r.servicesCents).toBe(0);
    expect(r.totalCents).toBe(5000 + 12000);
  });
});

/**
 * Chips cobrados do revendedor (19/12/2026)
 *
 * Pedido do dono: o chip vinculado é cobrado mesmo sem uso, porque já está
 * ativo e a CarBlock paga o custo do fornecedor por ele. Só cancelado e
 * descartado ficam de fora, porque encerraram a linha.
 */
describe("quais chips entram na cobrança", () => {
  // espelha public.reseller_billed_chip_statuses()
  const COBRADOS = [
    "ativo",
    "aguardando_ativacao",
    "inativo",
    "em_cancelamento",
    "reativacao_solicitada",
  ] as const;
  const NAO_COBRADOS = ["cancelado", "descartado"] as const;

  const conta = (status: string[]) => status.filter((s) => (COBRADOS as readonly string[]).includes(s)).length;

  it("conta ativo, aguardando ativação e sem uso", () => {
    // o caso do Celson: 126 ativos + 5 aguardando + 3 inativos
    expect(conta(["ativo", "aguardando_ativacao", "inativo"])).toBe(3);
  });

  it("deixa de fora cancelado e descartado", () => {
    expect(conta([...NAO_COBRADOS])).toBe(0);
    expect(conta(["ativo", "cancelado", "descartado"])).toBe(1);
  });

  it("o Celson: 134 vinculados geram R$ 1.862,60 de chips a R$ 13,90", () => {
    const vinculados = [
      ...Array(126).fill("ativo"),
      ...Array(5).fill("aguardando_ativacao"),
      ...Array(3).fill("inativo"),
    ];
    const qtd = conta(vinculados);
    expect(qtd).toBe(134);
    expect(qtd * 1390).toBe(186260);
  });

  it("total do mês do Celson com todos os chips cobrados", () => {
    const r = calculateReseller({
      vehicles: 147,
      bandCents: [350, 350, 320, 270, 250, 200, 170, 170],
      minimumCents: 0,
      pricingMode: "unitario",
      vehicleUnitCents: 500,
      chipUnitCents: 1390,
      chipCount: 134,
      charges: [{ key: "financeiro", label: "Financeiro", quantity: 1, unitCents: 15000 }],
    });
    // 735,00 veículos + 1.862,60 chips + 150,00 Financeiro
    expect(r.totalCents).toBe(274760);
  });
});
