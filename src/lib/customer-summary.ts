import { z } from "zod";
export const customerSummary = z.object({
  latest: z
    .object({
      at: z.string(),
      actor: z.string(),
      action: z.string(),
      fields: z.string().nullable(),
      old: z.string().nullable(),
      new: z.string().nullable(),
      months: z.string(),
      oldMonths: z.string(),
    })
    .nullish(),
  lines: z.number(),
  otherLines: z.number(),
  trackers: z.number(),
  otherTrackers: z.number(),
  tags: z.number(),
  otherTags: z.number(),
  monthly: z.number(),
  platformMonthly: z.number().optional(),
  ownLines: z.number().optional(),
  lineMonthly: z.number(),
  review: z.number(),
  floor: z.number(),
  missing: z.number(),
  tagMissing: z.number(),
});
export type Summary = z.infer<typeof customerSummary>;

export const vehiclePrice = { 1: 3500, 3: 9500, 6: 19000, 12: 36000 } as const;
export function priceReview(cents?: number | null, months = 1) {
  if (!cents) return "Conferir valor · sem preço";
  if (months === 1 && cents < 3500) return "Conferir valor · abaixo do mínimo mensal de R$ 35";
  if (cents < vehiclePrice[months as keyof typeof vehiclePrice])
    return "Conferir valor · desconto acima da tabela";
  return null;
}
