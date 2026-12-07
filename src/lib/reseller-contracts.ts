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
