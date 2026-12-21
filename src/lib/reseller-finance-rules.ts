import { z } from "zod";
export const novoCarneSchema=z.object({
  reseller:z.string().uuid(),
  kind:z.enum(["produto","servico"]),
  description:z.string().trim().min(3).max(500),
  notes:z.string().trim().max(2000).default(""),
  cadence:z.enum(["semanal","quinzenal","mensal"]),
  total_cents:z.number().int().positive().max(1_000_000_000),
  installments_count:z.number().int().min(1).max(60),
  first_due_date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const pagarParcelaSchema = z.object({ installment: z.string().uuid(), amount_cents: z.number().int().positive() });
