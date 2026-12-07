import { z } from "zod";
import { bandValuesSchema, MINIMUM_CENTS } from "./reseller-calculator";

/** Cadastro do revendedor. As seis faixas são obrigatórias para ativar. */
export const resellerSchema = z
  .object({
    legal_name: z.string().trim().max(150).default(""),
    trade_name: z.string().trim().max(120).default(""),
    document: z.string().trim().max(30).default(""),
    contact_name: z.string().trim().max(120).default(""),
    phone: z.string().trim().max(30).default(""),
    email: z.string().trim().max(160).default(""),
    notes: z.string().trim().max(2000).default(""),
    active: z.boolean().default(true),
    band_cents: z.array(z.number().int().min(0).max(1_000_000)).default([]),
    minimum_cents: z.number().int().min(0).max(100_000_000).default(MINIMUM_CENTS),
    chip_unit_cents: z.number().int().min(0).max(1_000_000).default(0),
    base_vehicles: z.number().int().min(0).max(10_000_000).default(0),
    fine_percent: z.number().min(0).max(100).default(2),
    interest_percent_month: z.number().min(0).max(100).default(1),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.legal_name && !v.trade_name) {
      ctx.addIssue({
        code: "custom",
        path: ["legal_name"],
        message: "Informe a razão social ou o nome fantasia.",
      });
    }
    if (v.legal_name && v.legal_name.length < 2) {
      ctx.addIssue({ code: "custom", path: ["legal_name"], message: "Razão social muito curta." });
    }
    if (v.trade_name && v.trade_name.length < 2) {
      ctx.addIssue({ code: "custom", path: ["trade_name"], message: "Nome fantasia muito curto." });
    }
    if (!v.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return;
    ctx.addIssue({ code: "custom", path: ["email"], message: "E-mail inválido." });
  });

export const saveResellerSchema = z
  .object({
    id: z.string().uuid().nullable().default(null),
    revision: z.number().int().min(0).default(0),
    data: resellerSchema,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.data.active) return;
    const bands = bandValuesSchema.safeParse(v.data.band_cents);
    if (!bands.success) {
      ctx.addIssue({
        code: "custom",
        path: ["data", "band_cents"],
        message: "Preencha o valor das seis faixas antes de ativar o revendedor.",
      });
    }
  });

export const resellerCountSchema = z
  .object({
    reseller: z.string().uuid(),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Competência inválida."),
    vehicles: z.number().int().min(0).max(10_000_000),
    chip_count: z.number().int().min(0).max(10_000_000).default(0),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

export const previewResellerCountSchema = z
  .object({
    reseller: z.string().uuid(),
    vehicles: z.number().int().min(0).max(10_000_000),
    chip_count: z.number().int().min(0).max(10_000_000).default(0),
  })
  .strict();

export const resellerListSchema = z.object({
  rows: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      legal_name: z.string().nullable(),
      trade_name: z.string().nullable(),
      document: z.string().nullable(),
      contact_name: z.string().nullable(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      notes: z.string().nullable(),
      active: z.boolean(),
      band_cents: z.array(z.number()),
      minimum_cents: z.number(),
      chip_unit_cents: z.number(),
      base_vehicles: z.number(),
      fine_percent: z.coerce.number(),
      interest_percent_month: z.coerce.number(),
      revision: z.number(),
      last_count: z
        .object({
          competence: z.string(),
          vehicles: z.number(),
          calculated_cents: z.number(),
        })
        .nullable(),
    }),
  ),
  total: z.number(),
});
export type ResellerRow = z.infer<typeof resellerListSchema>["rows"][number];

/** Competência atual no fuso de Brasília, no formato AAAA-MM. */
export function currentCompetence(now = new Date()): string {
  const fmt = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  });
  const parts = fmt.formatToParts(now);
  const ano = parts.find((p) => p.type === "year")?.value ?? "0000";
  const mes = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${ano}-${mes}`;
}

/* ---------------------------------------------------------------------- */
/* Operações do revendedor: movimentação, chips, serviços e painéis        */
/* ---------------------------------------------------------------------- */

export const movementSchema = z
  .object({
    reseller: z.string().uuid(),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Competência inválida."),
    kind: z.enum(["entrada", "saida"]),
    quantity: z.number().int().min(1, "Informe uma quantidade maior que zero.").max(10_000),
    reason: z.string().trim().max(160).default(""),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();
export type MovementInput = z.infer<typeof movementSchema>;

export const setChipsSchema = z
  .object({
    reseller: z.string().uuid(),
    chips: z.array(z.string().uuid()).min(1, "Selecione ao menos um chip.").max(500),
    vinculo: z.boolean(),
  })
  .strict();

export const chargeItemSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  kind: z.enum(["modulo", "servico"]),
  quantity: z.number().int().min(0).max(999),
  unit_cents: z.number().int().min(0).max(1_000_000),
});
export type ChargeItemInput = z.infer<typeof chargeItemSchema>;

export const saveChargesSchema = z
  .object({
    reseller: z.string().uuid(),
    items: z.array(chargeItemSchema).max(50),
  })
  .strict();

export const detailSchema = z
  .object({
    reseller: z.string().uuid(),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  })
  .strict();

export const resellerChipSummary = z.object({
  total: z.number(),
  ativos: z.number(),
  cancelados: z.number(),
  sem_uso: z.number(),
  em_cancelamento: z.number(),
  entraram_mes: z.number(),
  sairam_mes: z.number(),
});
export type ResellerChipSummary = z.infer<typeof resellerChipSummary>;

export const resellerDetailSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  legal_name: z.string().nullable(),
  active: z.boolean(),
  competence: z.string(),
  base_vehicles: z.number(),
  vehicles: z.number(),
  entered_month: z.number(),
  left_month: z.number(),
  vehicles_cents: z.number(),
  minimum_applied: z.boolean(),
  services_cents: z.number(),
  chips: resellerChipSummary,
  chips_cents: z.number(),
  total_cents: z.number(),
  fine_percent: z.coerce.number(),
  interest_percent_month: z.coerce.number(),
});
export type ResellerDetail = z.infer<typeof resellerDetailSchema>;

export const resellerDashboardSchema = z.object({
  competence: z.string(),
  resellers_total: z.number(),
  resellers_active: z.number(),
  vehicles_total: z.number(),
  chips_total: z.number(),
  chips_active: z.number(),
  chips_idle: z.number(),
  amount_cents: z.number(),
  rows: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      active: z.boolean(),
      vehicles: z.number(),
      chip_count: z.number(),
      amount_cents: z.number(),
    }),
  ),
});
export type ResellerDashboard = z.infer<typeof resellerDashboardSchema>;

export const lateChargesSchema = z.object({
  amount_cents: z.number(),
  days_late: z.number(),
  fine_cents: z.number(),
  interest_cents: z.number(),
  total_cents: z.number(),
});
export type LateCharges = z.infer<typeof lateChargesSchema>;

/** Encargos calculados no cliente, para a prévia na tela. */
export function computeLateCharges(
  amountCents: number,
  daysLate: number,
  finePercent: number,
  interestPercentMonth: number,
): LateCharges {
  const dias = Math.max(0, Math.trunc(daysLate));
  const valor = Math.max(0, Math.trunc(amountCents));
  if (dias === 0) {
    return {
      amount_cents: valor,
      days_late: 0,
      fine_cents: 0,
      interest_cents: 0,
      total_cents: valor,
    };
  }
  const fine = Math.round((valor * Math.max(0, finePercent)) / 100);
  const interest = Math.round((valor * Math.max(0, interestPercentMonth)) / 100 * dias / 30);
  return {
    amount_cents: valor,
    days_late: dias,
    fine_cents: fine,
    interest_cents: interest,
    total_cents: valor + fine + interest,
  };
}
