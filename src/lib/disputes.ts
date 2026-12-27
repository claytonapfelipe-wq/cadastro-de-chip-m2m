import { z } from "zod";
const amount = z.number().int().min(0).max(100000000);
const fields = z.object({
  ownerId: z.string().uuid().optional(),
  note: z.string().trim().min(1, "Informe a tratativa.").max(500),
  due: z.string().date(),
});
export const changeSchema = z.discriminatedUnion("kind", [
  fields.extend({
    kind: z.literal("open"),
    review: z.number().int().positive(),
    reference: z.string().trim().min(1).max(120),
    amount: amount.positive(),
  }),
  fields.extend({
    kind: z.literal("update"),
    id: z.string().uuid(),
    revision: z.number().int().positive(),
    credit: amount,
    refund: amount,
    close: z.boolean(),
  }),
]);
export type Change = z.infer<typeof changeSchema>;
export const snapshot = z.object({
  supplier: z.string().uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  review: z.number().int(),
  reference: z.string(),
  amount,
  credit: amount,
  refund: amount,
  closed: z.boolean(),
  revision: z.number().int(),
  due: z.string().date(),
  note: z.string(),
  actor: z.string(),
  owner: z.object({ id: z.string().uuid(), name: z.string() }).optional(),
});
export type Snapshot = z.infer<typeof snapshot>;
export function advance(
  previous: Snapshot,
  change: Extract<Change, { kind: "update" }>,
  actor: string,
): Snapshot {
  if (previous.closed || previous.revision !== change.revision)
    throw new Error("Contestação encerrada ou alterada. Atualize o histórico.");
  const credit = previous.credit + change.credit,
    refund = previous.refund + change.refund;
  if (credit + refund > previous.amount)
    throw new Error("O valor recebido ultrapassa o saldo pendente.");
  return {
    ...previous,
    credit,
    refund,
    closed: change.close || credit + refund === previous.amount,
    revision: previous.revision + 1,
    due: change.due,
    note: change.note,
    actor,
  };
}
export function summarizeDisputes(items: Snapshot[], today: string) {
  let pending = 0,
    credit = 0,
    refund = 0,
    overdue = 0,
    unrecovered = 0;
  for (const d of items) {
    credit += d.credit;
    refund += d.refund;
    const rest = d.amount - d.credit - d.refund;
    if (d.closed) unrecovered += rest;
    else {
      pending += rest;
      if (d.due < today) overdue++;
    }
  }
  return { pending, credit, refund, overdue, unrecovered };
}
