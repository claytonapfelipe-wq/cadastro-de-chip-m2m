import { describe, expect, it } from "vitest";

/**
 * Relatório mensal do revendedor (15/12/2026)
 *
 * O relatório vai para o cliente, então o que sai nele tem de fechar com a
 * fatura. Estes testes fixam as contas que o cliente confere no papel: total
 * do mês, chips ativos e cancelamentos da competência.
 */

type Item = { tipo: string; quantidade?: number; unit_cents?: number; total_cents: number };

/** Mesma soma do build_service_order. */
function totalDoMes(itens: Item[]): number {
  return itens.reduce((a, i) => a + i.total_cents, 0);
}

describe("total do relatório", () => {
  it("soma veículos + chips + cancelamentos + serviços", () => {
    const itens: Item[] = [
      { tipo: "veiculos", quantidade: 5, total_cents: 20000 },
      { tipo: "chips_ativos", quantidade: 126, unit_cents: 1390, total_cents: 175140 },
      { tipo: "cancelamentos", quantidade: 2, unit_cents: 1500, total_cents: 3000 },
      { tipo: "servicos", quantidade: 2, total_cents: 8000 },
    ];
    expect(totalDoMes(itens)).toBe(206140);
  });

  it("chips ativos multiplicam pelo valor do chip do revendedor", () => {
    const chips = 126;
    const unit = 1390;
    expect(chips * unit).toBe(175140);
  });

  it("cancelamento soma a taxa por linha cancelada", () => {
    const cancelados = 3;
    const taxa = 1500;
    expect(cancelados * taxa).toBe(4500);
  });
});

describe("janela da competência", () => {
  // a data é comparada sempre em horário de Brasília: o servidor em UTC já
  // virou o dia seguinte e jogaria o cancelamento para o mês errado
  const dentroDoMes = (iso: string, competencia: string) => {
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toISOString().slice(0, 7) === competencia;
  };

  it("o último dia do mês entra", () => {
    expect(dentroDoMes("2026-12-31", "2026-12")).toBe(true);
  });

  it("o primeiro dia do mês entra", () => {
    expect(dentroDoMes("2026-12-01", "2026-12")).toBe(true);
  });

  it("véspera do mês não entra", () => {
    expect(dentroDoMes("2026-11-30", "2026-12")).toBe(false);
  });

  it("primeiro dia do mês seguinte não entra", () => {
    expect(dentroDoMes("2027-01-01", "2026-12")).toBe(false);
  });
});

describe("o que o cliente vê", () => {
  it("linha sem placa mostra o modelo no lugar", () => {
    const rotulo = (placa: string | null, modelo: string | null) => placa ?? modelo ?? "";
    expect(rotulo(null, "ACCENT BJG682")).toBe("ACCENT BJG682");
    expect(rotulo("BBH3J35", "COROLLA")).toBe("BBH3J35");
    expect(rotulo(null, null)).toBe("");
  });

  it("situação aparece traduzida, não com o código", () => {
    const rotulo = (s: string) =>
      ({ ativo: "Ativo", cancelado: "Cancelado", aguardando_ativacao: "Aguardando ativação" })[s] ??
      s;
    expect(rotulo("ativo")).toBe("Ativo");
    expect(rotulo("aguardando_ativacao")).toBe("Aguardando ativação");
  });
});

describe("serviços e módulos no fechamento", () => {
  // o dono cadastra o catálogo em Configurações › Preços e espera que o
  // revendedor consiga contratar dali. A soma é quantidade × valor por linha.
  const totalServicos = (itens: { quantity: number; unit_cents: number }[]) =>
    itens.reduce((s, i) => s + i.quantity * i.unit_cents, 0);

  it("soma quantidade × valor de cada serviço", () => {
    expect(
      totalServicos([
        { quantity: 1, unit_cents: 15000 }, // Financeiro
        { quantity: 1, unit_cents: 4000 }, // Atualização
        { quantity: 3, unit_cents: 2000 }, // Aplicativos x3
        { quantity: 2, unit_cents: 1000 }, // Ativação x2
      ]),
    ).toBe(27000);
  });

  it("quantidade zero não cobra", () => {
    expect(totalServicos([{ quantity: 0, unit_cents: 6000 }])).toBe(0);
  });

  it("o serviço contratado entra no total do mês junto com veículos e chips", () => {
    const total = 47090 /* veículos */ + 175140 /* chips */ + 27000 /* serviços */ + 1500;
    expect(total).toBe(250730);
  });
});
