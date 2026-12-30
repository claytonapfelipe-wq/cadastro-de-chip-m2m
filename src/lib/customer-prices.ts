import { z } from "zod";
export const portfolio = z.object({
  active: z.boolean(),
  cancelled: z.number(),
  trackers: z.number(),
  items: z.array(
    z.object({
      kind: z.enum(["chip", "tag"]),
      id: z.string().uuid(),
      revision: z.number(),
      label: z.string(),
      months: z.number(),
      due: z.string().nullable(),
      started: z.string().nullable(),
      net: z.number(),
      gross: z.number().nullable(),
    }),
  ),
});
const cents = z.number().int().nonnegative().max(2147483647);
export const prices = z.object({
  id: z.string().uuid(),
  months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  due: z.string().date(),
  discount: cents,
  percent: z.boolean(),
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        revision: z.number().int(),
        kind: z.enum(["chip", "tag"]),
        gross: cents.positive(),
      }),
    )
    .min(1)
    .max(500),
});
export function quote(values: number[], discount: number, percent: boolean) {
  const gross = values.reduce((a, b) => a + b, 0);
  const off = percent ? Math.round((gross * discount) / 10000) : discount;
  return { gross, off, total: gross - off };
}
