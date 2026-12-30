import { z } from "zod";
export const customerSummary = z.object({
  lines: z.number(),
  otherLines: z.number(),
  trackers: z.number(),
  otherTrackers: z.number(),
  tags: z.number(),
  otherTags: z.number(),
  monthly: z.number(),
  lineMonthly: z.number(),
  review: z.number(),
  floor: z.number(),
  missing: z.number(),
  tagMissing: z.number(),
});
export type Summary = z.infer<typeof customerSummary>;

export function priceReview(cents?: number | null, months = 1) {
  if (!cents) return "Conferir valor · sem preço";
  if (cents < 3000 && months === 1) return "Conferir valor · abaixo do mínimo mensal de R$ 30";
  if (cents < 3500 * months)
    return months === 1
      ? "Conferir valor · abaixo de R$ 35"
      : "Conferir valor · revisar desconto do ciclo";
  return null;
}
