import { z } from "zod";
import { bandValuesSchema, MINIMUM_CENTS, pricingModeSchema } from "./reseller-calculator";

/** Cadastro do revendedor. As oito faixas são obrigatórias para ativar. */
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
    /** "faixas" = progressivo; "unitario" = valor único por placa. */
    pricing_mode: pricingModeSchema.default("faixas"),
    vehicle_unit_cents: z.number().int().min(0).max(1_000_000).default(0),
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
    // o modo que está em uso é que precisa estar completo
    if (v.data.pricing_mode === "unitario") {
      if (v.data.vehicle_unit_cents <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "vehicle_unit_cents"],
          message: "Informe o valor único por placa antes de ativar o revendedor.",
        });
      }
      return;
    }
    const bands = bandValuesSchema.safeParse(v.data.band_cents);
    if (!bands.success) {
      ctx.addIssue({
        code: "custom",
        path: ["data", "band_cents"],
        message: "Preencha o valor das oito faixas antes de ativar o revendedor.",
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
      pricing_mode: pricingModeSchema.default("faixas"),
      vehicle_unit_cents: z.number().default(0),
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
  previous_invoiced: z.number().nullable(),
  locked_through: z.string().nullable(),
  invoiced_vehicles: z.number().nullable(),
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
  pricing_mode: pricingModeSchema.default("faixas"),
  vehicle_unit_cents: z.number().default(0),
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
      /** módulos e serviços adicionais contratados, em centavos */
      services_cents: z.number().default(0),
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

/* ---------------------------------------------------------------------- */
/* Faturas: ciclo de contagem (8 a 15) e vencimento (dia 25)               */
/* ---------------------------------------------------------------------- */

export const resellerCycleSchema = z.object({
  competence: z.string(),
  window_start: z.string(),
  window_end: z.string(),
  due_date: z.string(),
});
export type ResellerCycle = z.infer<typeof resellerCycleSchema>;

export const invoiceStatusSchema = z.enum(["aberta", "paga", "cancelada"]);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

export const invoiceDetailSchema = z.object({
  id: z.string().uuid(),
  competence: z.string(),
  vehicles: z.number(),
  chip_count: z.number(),
  vehicles_cents: z.number(),
  services_cents: z.number(),
  chips_cents: z.number(),
  total_cents: z.number(),
  minimum_applied: z.boolean(),
  due_date: z.string(),
  status: invoiceStatusSchema,
  paid_at: z.string().nullable(),
  paid_cents: z.number().nullable(),
  notes: z.string().nullable(),
  days_late: z.number(),
  late: lateChargesSchema,
});
export type InvoiceDetail = z.infer<typeof invoiceDetailSchema>;

export const invoiceRowSchema = z.object({
  id: z.string().uuid(),
  reseller_id: z.string().uuid(),
  competence: z.string(),
  total_cents: z.number(),
  due_date: z.string(),
  status: invoiceStatusSchema,
  paid_at: z.string().nullable(),
  paid_cents: z.number().nullable(),
});
export type InvoiceRow = z.infer<typeof invoiceRowSchema>;

export const generateInvoiceSchema = z
  .object({
    reseller: z.string().uuid(),
    competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Competência inválida."),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

export const closeCompetenceSchema = z
  .object({ expected:z.record(z.string().uuid(),z.number().int().nonnegative()), competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Competência inválida.") })
  .strict();

export const markPaidSchema = z
  .object({
    invoice: z.string().uuid(),
    paid_cents: z.number().int().min(0).nullable().default(null),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

/**
 * Calcula o ciclo a partir de uma data, para a tela mostrar em que fase está.
 * Não substitui o banco: a verdade é `reseller_cycle`.
 */
export function cyclePhase(
  competence: string,
  today = new Date(),
): "antes" | "contagem" | "fechamento" | "vencida" | "encerrada" {
  const [ano, mes] = competence.split("-").map(Number);
  if (!ano || !mes) return "encerrada";

  // Ler as partes evita o desvio de fuso: new Date("2026-12-08") vira
  // meia-noite UTC e, num fuso a oeste, recua para o dia anterior.
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(today);
  const num = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? 0);

  const inicio = Date.UTC(ano, mes - 1, 8);
  const fim = Date.UTC(ano, mes - 1, 15);
  const venc = Date.UTC(ano, mes - 1, 25);
  const agora = Date.UTC(num("year"), num("month") - 1, num("day"));

  if (agora < inicio) return "antes";
  if (agora <= fim) return "contagem";
  if (agora <= venc) return "fechamento";
  return "vencida";
}

export const cyclePhaseLabel: Record<ReturnType<typeof cyclePhase>, string> = {
  antes: "Fora do período de contagem",
  contagem: "Contagem aberta (dia 8 a 15)",
  fechamento: "Contagem encerrada — fatura até dia 25",
  vencida: "Vencimento passado",
  encerrada: "Encerrada",
};

/* ---------------------------------------------------------------------- */
/* Vínculo exclusivo do chip                                               */
/* ---------------------------------------------------------------------- */

export const freeChipSchema = z.object({
  id: z.string().uuid(),
  iccid: z.string(),
  msisdn: z.string().nullable(),
  status: z.string(),
});

export const takenChipSchema = freeChipSchema.extend({
  holder_kind: z.enum(["cliente", "revendedor"]),
  holder_name: z.string(),
});

export const chipBindingOverview = z.object({
  available: z.array(freeChipSchema),
  taken: z.array(takenChipSchema),
});
export type ChipBindingOverview = z.infer<typeof chipBindingOverview>;

export type FreeChip = z.infer<typeof freeChipSchema>;
export type TakenChip = z.infer<typeof takenChipSchema>;

/** Texto que explica com quem o chip está. */
export function holderDescription(chip: TakenChip): string {
  return chip.holder_kind === "cliente"
    ? `Vinculado ao cliente ${chip.holder_name} — não disponível`
    : `Vinculado ao revendedor ${chip.holder_name} — não disponível`;
}

export const transferLineSchema = z.object({
  source:z.string().uuid(), target:z.string().uuid(), chip:z.string().uuid(),
  revision:z.number().int().positive(), rate:z.number().int().nonnegative(),
}).strict().refine(v=>v.source!==v.target,"Escolha outro revendedor.");

export const resellerLineSchema = freeChipSchema.extend({
  revision:z.number().int(), imei:z.string().nullable(),
  vehicle_plate:z.string().nullable(), vehicle_model:z.string().nullable(),
});
export const lineStates:Record<string,string> = {
  ativo:"Ativa", aguardando_ativacao:"Bloqueada · aguardando ativação",
  em_cancelamento:"Em cancelamento", cancelado:"Cancelada",
  reativacao_solicitada:"Reativação solicitada", inativo:"Inativa", descartado:"Descartada",
};
export function matchesLine(c:FreeChip & Partial<z.infer<typeof resellerLineSchema>>,text:string) {
  const clean=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,"");
  const term=clean(text);
  return !text.trim() || !!term && [c.msisdn,c.iccid,c.imei,c.vehicle_plate,c.vehicle_model]
    .some(v=>v && clean(v).includes(term));
}

export const confirmedMovementSchema = movementSchema.extend({
  expected: z.number().int().nonnegative(),
});

export function fleetComparison(current: number, entered: number, left: number, priorInvoice: number | null) {
  const opening = current - entered + left;
  const previous = priorInvoice ?? opening;
  return {opening, previous, change: current - previous, mismatch: opening !== previous};
}

export function invoiceBalances(invoices: Pick<InvoiceRow,"status"|"total_cents"|"paid_cents">[]) {
  let total=0, aberto=0;
  for(const i of invoices) {
    if (i.status==="cancelada") continue;
    total+=i.total_cents;
    if (i.status==="aberta") aberto+=Math.max(0,i.total_cents-(i.paid_cents??0));
  }
  return {total,aberto};
}
