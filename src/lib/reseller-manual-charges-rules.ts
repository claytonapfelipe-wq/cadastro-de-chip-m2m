import { z } from "zod";

export const registrarCobrancaInternaSchema=z.object({
 reseller:z.string().uuid(),
 competence:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
 description:z.string().trim().min(3).max(500),
 amount_cents:z.number().int().positive().max(1_000_000_000),
 due_date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
 reference:z.string().trim().max(80).default(""),
 notes:z.string().trim().max(2000).default(""),
});
export const quitarCobrancaInternaSchema=z.object({
 charge:z.string().uuid(),
 notes:z.string().trim().max(2000).default(""),
});
export const listarCobrancasInternasSchema=z.object({reseller:z.string().uuid()});
