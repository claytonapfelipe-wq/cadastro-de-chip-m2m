import { z } from "zod";

/** Normaliza nome para comparação (mesma regra do banco: normalize_name). */
export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

const optText = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .optional()
    .transform((v) => (v ? v : null));

export const supplierSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  company_name: z
    .string()
    .trim()
    .min(2, "Informe o nome da empresa.")
    .max(120, "Nome da empresa muito longo."),
  contact_name: optText(120, "Nome do atendente muito longo."),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9()+ .-]{8,25}$/.test(v), "Telefone inválido.")
    .transform((v) => (v ? v : null)),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .refine((v) => !v || z.string().email().max(254).safeParse(v).success, "E-mail inválido.")
    .transform((v) => (v ? v : null)),
  notes: optText(2000, "Observações muito longas (máx. 2000)."),
  carrier_ids: z.array(z.string().uuid()).max(100).default([]),
});
export const carrierNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nome da operadora deve ter de 2 a 60 caracteres.")
    .max(60, "Nome da operadora deve ter de 2 a 60 caracteres."),
});
export const carrierSaveSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  name: z
    .string()
    .trim()
    .min(2, "Nome da operadora deve ter de 2 a 60 caracteres.")
    .max(60, "Nome da operadora deve ter de 2 a 60 caracteres."),
});
export const carrierActiveSchema = z.object({ id: z.string().uuid(), active: z.boolean() });
export const supplierActiveSchema = z.object({ id: z.string().uuid(), active: z.boolean() });

/** Aviso de estoque baixo: cada fornecedor liga ou desliga o seu. */
export const supplierStockAlertSchema = z.object({
  id: z.string().uuid(),
  enabled: z.boolean(),
  min_stock: z
    .number()
    .int("Estoque mínimo deve ser um número inteiro.")
    .min(0, "Estoque mínimo não pode ser negativo.")
    .max(100000, "Estoque mínimo muito alto."),
});

/** Confirmar que um alerta de estoque foi resolvido (o aviso some). */
export const stockAckSchema = z.object({ id: z.string().uuid() });

export type SupplierRow = {
  id: string;
  company_name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  active: boolean;
  updated_at: string;
  carrier_ids: string[];
};
export type SupplierFilter = {
  q?: string | undefined;
  status?: "todos" | "ativos" | "inativos" | undefined;
  carrier?: string | undefined;
  sort?: "nome" | "nome_desc" | "atualizado" | undefined;
};

export function filterSuppliers<T extends SupplierRow>(rows: T[], f: SupplierFilter): T[] {
  const q = normalizeName(f.q ?? "");
  const out = rows.filter((r) => {
    if (f.status === "ativos" && !r.active) return false;
    if (f.status === "inativos" && r.active) return false;
    if (f.carrier && !r.carrier_ids.includes(f.carrier)) return false;
    if (q) {
      const hay = normalizeName(
        [r.company_name, r.contact_name, r.email, r.phone].filter(Boolean).join(" "),
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const byName = (a: T, b: T) => a.company_name.localeCompare(b.company_name, "pt-BR");
  if (f.sort === "nome_desc") out.sort((a, b) => byName(b, a));
  else if (f.sort === "atualizado") out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  else out.sort(byName);
  return out;
}

/* ---------------------------------------------------------------------- */
/* Aviso de estoque                                                       */
/* ---------------------------------------------------------------------- */

export const supplierStockSchema = z.object({
  id: z.string().uuid(),
  company_name: z.string(),
  active: z.boolean(),
  stock_alert_enabled: z.boolean(),
  min_stock: z.number().int(),
  stock: z.number().int(),
  below: z.boolean(),
  acknowledged: z.boolean().default(false),
  acknowledged_at: z.string().nullable().default(null),
  acknowledged_by_name: z.string().nullable().default(null),
  stock_at_ack: z.number().int().nullable().default(null),
});
export type SupplierStock = z.infer<typeof supplierStockSchema>;

export const stockSummarySchema = z.object({
  suppliers: z.array(supplierStockSchema),
  alerts: z.array(supplierStockSchema),
  acknowledged: z.array(supplierStockSchema).default([]),
});
export type StockSummary = z.infer<typeof stockSummarySchema>;

/** Frase do aviso, igual em qualquer tela que a mostre. */
export function stockAlertMessage(s: SupplierStock): string {
  const unidade = s.stock === 1 ? "chip livre" : "chips livres";
  return `${s.company_name}: ${s.stock} ${unidade} (mínimo ${s.min_stock})`;
}

/**
 * Só alerta quem ligou o aviso, está ativo, chegou ao mínimo ou abaixo dele e
 * ainda não foi confirmado como resolvido. O cálculo de verdade é feito no
 * banco (supplier_stock_summary); esta função repete a regra para a tela poder
 * filtrar sem depender do servidor.
 */
export function shouldAlert(s: SupplierStock): boolean {
  return s.stock_alert_enabled && s.active && s.stock <= s.min_stock && !s.acknowledged;
}

/**
 * Confirmação ainda vale? Se o estoque caiu abaixo do que havia quando alguém
 * confirmou, o alerta precisa voltar a aparecer.
 */
export function ackStillValid(s: SupplierStock): boolean {
  if (!s.acknowledged) return false;
  if (s.stock_at_ack === null) return false;
  return s.stock >= s.stock_at_ack;
}
