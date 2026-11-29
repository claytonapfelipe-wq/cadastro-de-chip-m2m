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
export const supplierActiveSchema = z.object({ id: z.string().uuid(), active: z.boolean() });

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
