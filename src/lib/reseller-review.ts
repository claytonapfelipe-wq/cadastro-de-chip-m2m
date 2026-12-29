import { z } from "zod";
const cents = z.number().int();
export const reviewSchema = z.object({
  source: z.enum(["invoice", "count", "estimate"]),
  total: cents,
  report: cents,
  cancellation: cents,
  reactivation: cents.default(0),
  manual: cents,
  installments: cents,
  pendingCancel: cents,
  pendingResume: cents,
  events: z.array(
    z.object({
      line: z.string(),
      day: z.string().date(),
      state: z.enum(["em_cancelamento", "cancelado", "reativacao_solicitada", "ativo"]),
      fee: cents.nullable(),
    }),
  ),
});
export type Review = z.infer<typeof reviewSchema>;
export function reviewTotals(r: Review) {
  const resumed = r.events.filter((e) => e.state === "ativo");
  return {
    cancelled: r.events.filter((e) => e.state === "cancelado").length,
    resumed: resumed.length,
    fees: resumed.some((e) => e.fee === null)
      ? null
      : resumed.reduce((sum, e) => sum + (e.fee ?? 0), 0),
    difference: r.total - r.report,
  };
}
