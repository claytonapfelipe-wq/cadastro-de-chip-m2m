import { differenceInCalendarDays, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { Snapshot } from "./disputes";
export function deadlineLabel(due: string, today: string) {
  const days = differenceInCalendarDays(parseISO(due), parseISO(today));
  if (days < 0) return "Em atraso";
  if (days === 0) return "Vence hoje";
  if (days <= 3) return "Vence em até 3 dias";
  return "Agendada";
}
export function recurringSuppliers(
  reviews: { supplier: string; month: string; flagged: number }[],
) {
  const months = new Map<string, Set<string>>();
  for (const r of reviews) {
    if (!r.flagged) continue;
    const set = months.get(r.supplier) ?? new Set<string>();
    set.add(r.month);
    months.set(r.supplier, set);
  }
  return [...months]
    .filter(([, set]) => set.size >= 2)
    .map(([id, set]) => ({ id, count: set.size }))
    .sort((a, b) => b.count - a.count);
}
type Case = { current: Snapshot; history: { at: string; event: Snapshot }[] };
export function monthlyRecovery(cases: Case[]) {
  const months = new Map<string, { month: string; credit: number; refund: number }>();
  for (const c of cases) {
    let credit = 0,
      refund = 0;
    for (const { at, event } of c.history) {
      if (event.credit === credit && event.refund === refund) continue;
      const month = formatInTimeZone(at, "America/Sao_Paulo", "yyyy-MM");
      const row = months.get(month) ?? { month, credit: 0, refund: 0 };
      row.credit += event.credit - credit;
      row.refund += event.refund - refund;
      credit = event.credit;
      refund = event.refund;
      months.set(month, row);
    }
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}
