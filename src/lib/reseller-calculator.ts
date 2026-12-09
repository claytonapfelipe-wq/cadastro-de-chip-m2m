import { z } from "zod";

/**
 * Calculadora de revendedor — regras CarBlock (06/12/2026).
 *
 * Estrutura fixa de faixas; os VALORES são definidos por revendedor.
 * Ao ativar um revendedor, o cadastro da calculadora é OBRIGATÓRIO: sem as
 * oito faixas preenchidas não há como cobrar corretamente.
 *
 * Faixas: até 50 | 51–100 | 101–200 | 201–500 | 501–800 | 801+
 * Mínimo mensal: R$ 200,00 por revendedor.
 *
 * Cálculo sempre PROGRESSIVO: cada faixa só vale para os veículos que estão
 * nela. Crescer nunca reduz a mensalidade.
 *
 * Composição da fatura:
 *   veículos (com mínimo) + módulos + serviços adicionais + chips + extras − desconto
 */

const cents = z.number().int().min(0).max(1_000_000_000);
const quantity = z.number().int().min(0).max(10_000_000);

/** Limites superiores fixos. `null` = última faixa, sem limite. */
export const BAND_LIMITS: readonly (number | null)[] = [50, 80, 100, 150, 200, 500, 800, null];

/**
 * As oito faixas da tabela da empresa. O limite de cada faixa é fixo; o que o
 * revendedor tem é o VALOR por veículo de cada faixa.
 */
export const BAND_LABELS = [
  "Até 50 veículos",
  "51 a 80 veículos",
  "81 a 100 veículos",
  "101 a 150 veículos",
  "151 a 200 veículos",
  "201 a 500 veículos",
  "501 a 800 veículos",
  "Acima de 800 veículos",
] as const;

export const MINIMUM_CENTS = 20_000; // R$ 200,00

/** Valores apenas para começar — cada revendedor recebe a sua cópia. */
export const DEFAULT_BAND_CENTS = [400, 350, 320, 270, 250, 220, 200, 170] as const;

/**
 * Valores das oito faixas, em centavos, do menor para o maior.
 * O revendedor pode editar qualquer um deles.
 */
export const bandValuesSchema = z
  .array(cents)
  .length(8, "Informe o valor das oito faixas.");

export type BandValues = z.infer<typeof bandValuesSchema>;

/** Cobrança mensal fixa, qualquer que seja a quantidade de veículos. */
export const chargeItemSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  quantity: quantity.default(0),
  unitCents: cents,
});
export type ChargeItem = z.infer<typeof chargeItemSchema>;

/**
 * MÓDULOS: os sistemas que o revendedor usa.
 * Valor fixo mensal, não escala com veículos.
 */
export const MODULE_CATALOG = [
  { key: "financeiro", label: "Financeiro", defaultCents: 5000 },
  { key: "notas_fiscais", label: "Notas fiscais", defaultCents: 3000 },
] as const;

/**
 * SERVIÇOS ADICIONAIS: manutenção da plataforma.
 * Valor fixo mensal, não escala com veículos.
 *
 * Atenção: o CHIP M2M não entra aqui. Chip é cobrado por unidade,
 * pelo campo próprio da calculadora (`chipUnitCents`).
 */
export const ADDITIONAL_SERVICES = [
  { key: "atualizacao_sistema", label: "Atualização mensal do sistema", defaultCents: 4000 },
  { key: "aplicativos", label: "Aplicativos e plataformas", defaultCents: 2000 },
  { key: "cancelamentos", label: "Cancelamentos", defaultCents: 1000 },
  { key: "ativacao", label: "Ativação", defaultCents: 1000 },
] as const;

/** Catálogo completo, só para montar a tela. */
export const CHARGE_CATALOG = [
  ...MODULE_CATALOG.map((item) => ({ ...item, group: "módulo" as const })),
  ...ADDITIONAL_SERVICES.map((item) => ({ ...item, group: "serviço adicional" as const })),
];

/** Revendedor novo começa sem nada contratado. */
export function defaultChargeItems(): ChargeItem[] {
  return CHARGE_CATALOG.map((item) => ({
    key: item.key,
    label: item.label,
    quantity: 0,
    unitCents: item.defaultCents,
  }));
}

export const resellerCalculationSchema = z.object({
  /** Quantidade INFORMADA pelo colaborador na contagem do mês. */
  vehicles: quantity,
  bandCents: bandValuesSchema,
  minimumCents: cents.default(MINIMUM_CENTS),
  /** Módulos e serviços adicionais contratados (quantidade 0 = não contratado). */
  charges: z.array(chargeItemSchema).max(50).default([]),
  /** Valor unitário do chip M2M neste contrato. */
  chipUnitCents: cents.default(0),
  /** Quantos chips entram na cobrança deste mês. */
  chipCount: quantity.default(0),
  extrasCents: cents.default(0),
  discountCents: cents.default(0),
});
export type ResellerCalculationInput = z.input<typeof resellerCalculationSchema>;

export type BandBreakdown = {
  label: string;
  from: number;
  to: number | null;
  vehiclesInBand: number;
  unitCents: number;
  subtotalCents: number;
};

export type ChargeBreakdown = {
  key: string;
  label: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
  group: "módulo" | "serviço adicional" | "outro";
};

export type ResellerCalculation = {
  vehicles: number;
  bands: BandBreakdown[];
  vehiclesSubtotalCents: number;
  minimumApplied: boolean;
  vehiclesBilledCents: number;
  chargeBreakdown: ChargeBreakdown[];
  modulesCents: number;
  servicesCents: number;
  chipsCents: number;
  extrasCents: number;
  discountCents: number;
  totalCents: number;
  discountClipped: boolean;
};

/** Soma progressiva: cada faixa cobra apenas pelos veículos que estão nela. */
function progressiveVehicles(vehicles: number, bandCents: readonly number[]) {
  const bands: BandBreakdown[] = [];
  let walked = 0;

  for (let i = 0; i < BAND_LIMITS.length; i++) {
    const limit = BAND_LIMITS[i] ?? null;
    const end = limit === null ? vehicles : Math.min(vehicles, limit);
    const inBand = Math.max(0, end - walked);
    const unit = bandCents[i]!;

    if (inBand > 0) {
      bands.push({
        label: BAND_LABELS[i]!,
        from: walked + 1,
        to: limit,
        vehiclesInBand: inBand,
        unitCents: unit,
        subtotalCents: inBand * unit,
      });
    }

    walked = end;
    if (limit === null || vehicles <= limit) break;
  }

  return bands;
}

export function calculateReseller(raw: ResellerCalculationInput): ResellerCalculation {
  const input = resellerCalculationSchema.parse(raw);
  const { vehicles, bandCents, minimumCents, charges, chipUnitCents, chipCount } = input;

  const bands = progressiveVehicles(vehicles, bandCents);
  const vehiclesSubtotalCents = bands.reduce((sum, band) => sum + band.subtotalCents, 0);
  const minimumApplied = vehiclesSubtotalCents < minimumCents;
  const vehiclesBilledCents = Math.max(vehiclesSubtotalCents, minimumCents);

  const chargeBreakdown: ChargeBreakdown[] = charges
    .filter((item) => item.quantity > 0)
    .map((item) => {
      const known = CHARGE_CATALOG.find((catalogItem) => catalogItem.key === item.key);
      return {
        key: item.key,
        label: item.label,
        quantity: item.quantity,
        unitCents: item.unitCents,
        totalCents: item.quantity * item.unitCents,
        group: known ? known.group : ("outro" as const),
      };
    });

  const modulesCents = chargeBreakdown
    .filter((item) => item.group === "módulo")
    .reduce((sum, item) => sum + item.totalCents, 0);
  const servicesCents = chargeBreakdown
    .filter((item) => item.group !== "módulo")
    .reduce((sum, item) => sum + item.totalCents, 0);

  const chipsCents = chipCount * chipUnitCents;
  const grossCents =
    vehiclesBilledCents + modulesCents + servicesCents + chipsCents + input.extrasCents;
  const totalCents = Math.max(0, grossCents - input.discountCents);

  for (const value of [grossCents, totalCents, chipsCents]) {
    if (!Number.isSafeInteger(value)) throw new Error("Valor excede o limite de cálculo.");
  }

  return {
    vehicles,
    bands,
    vehiclesSubtotalCents,
    minimumApplied,
    vehiclesBilledCents,
    chargeBreakdown,
    modulesCents,
    servicesCents,
    chipsCents,
    extrasCents: input.extrasCents,
    discountCents: input.discountCents,
    totalCents,
    discountClipped: input.discountCents > grossCents,
  };
}

/**
 * O contrato só vale para cobrar quando as oito faixas estão definidas.
 * Regra do dono: ao ativar o revendedor, preencher a calculadora é obrigatório.
 */
export function assertContractReady(raw: { bandCents: readonly number[]; minimumCents?: number }) {
  const parsed = z
    .object({ bandCents: bandValuesSchema, minimumCents: cents.default(MINIMUM_CENTS) })
    .safeParse(raw);
  if (!parsed.success) {
    return { ready: false as const, message: "Preencha o valor das oito faixas antes de ativar o revendedor." };
  }
  return { ready: true as const, contract: parsed.data };
}

/** Formata em reais para exibição. */
export function formatBRL(value: number): string {
  return (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
