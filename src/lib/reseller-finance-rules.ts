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

export function monthEnd(month: string) {
  const end = new Date(month + "-01T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}

export function chargeBalance(items: {total_cents?:number;amount_cents?:number;paid_cents:number|null;due_date:string|null;status?:string}[], today:string) {
  let total=0, paid=0, overdue=0, lateCount=0;
  for (const item of items) {
    if (item.status==="cancelada") continue;
    const amount=Number(item.total_cents ?? item.amount_cents ?? 0);
    const received=Math.min(amount,Math.max(0,Number(item.paid_cents ?? 0)));
    total+=amount;
    paid+=received;
    if (item.due_date && item.due_date<today && amount>received) {
      overdue+=amount-received;
      lateCount++;
    }
  }
  return {total,paid,overdue,lateCount};
}

/** Mesmo arredondamento da geração de carnês no banco. */
export function installmentPreview(total: string, count: number) {
  if (!/^\d+([,.]\d{1,2})?$/.test(total.trim()) || !Number.isInteger(count) || count<1 || count>60) return null;
  const cents=Math.round(Number(total.replace(",","."))*100);
  if(cents<count||cents>1_000_000_000) return null;
  const regular=Math.floor(cents/count);
  return {cents,regular,last:regular+cents%count};
}
