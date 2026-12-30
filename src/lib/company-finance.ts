import { z } from "zod";

const amount = z.number().int().nonnegative();
export const financeMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const companyFinanceSchema = z.object({
  stockCost: amount.optional(),
  monthly: amount.optional(),
  discounts: amount.optional(),
  pendingCost: amount.optional(),
  pendingMissing: amount.optional(),
  inactiveOwners: amount.optional(),
  unpaidLines: amount.optional(),
  noEquipment: amount.optional(),
  candidates: amount,
  savings: amount,
  unknownSavings: amount,
  customers: amount,
  chips: amount,
  tags: amount,
  trackers: amount,
  active: amount,
  cost: amount,
  free: amount,
  freeCost: amount,
  freeWithTracker: amount,
  missingCost: amount,
  chipRevenue: amount,
  tagRevenue: amount,
  missingPrice: amount,
  cancel: amount,
  resume: amount,
  pendingCancel: amount,
  pendingResume: amount,
  missingFees: amount,
  forecast: amount,
  issued: amount,
  manual: amount,
  installments: amount,
  received: amount,
});
export function consolidate(d: z.infer<typeof companyFinanceSchema>) {
  const registered = d.issued + d.manual + d.installments;
  const revenue = d.chipRevenue + d.tagRevenue + d.forecast + registered;
  const expenses = d.cost + (d.pendingCost ?? 0) + d.cancel + d.resume;
  const balance = revenue - expenses;
  return {
    registered,
    revenue,
    expenses,
    balance,
    margin: revenue ? balance / revenue : null,
    incomplete: !!(d.free || d.pendingMissing || d.missingCost || d.missingPrice || d.missingFees),
  };
}
