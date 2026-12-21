import { z } from "zod";
export const ordemItemSchema=z.object({
  description:z.string().trim().min(3).max(350),
  quantity:z.number().int().min(1).max(10000),
  unit_cents:z.number().int().min(0).max(1_000_000_000),
});
export const novaOrdemSchema=z.object({
  reseller:z.string().uuid(),
  date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title:z.string().trim().min(3).max(200),
  location:z.string().trim().max(250),
  technician:z.string().trim().max(120),
  notes:z.string().trim().max(2000),
  items:z.array(ordemItemSchema).min(1).max(30),
});
