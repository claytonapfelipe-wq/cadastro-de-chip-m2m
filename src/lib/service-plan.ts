import { addMonths, format, parseISO, differenceInCalendarMonths, isValid } from "date-fns";
import { z } from "zod";

export const periods = { 1: "Mensal", 3: "Trimestral", 6: "Semestral", 12: "Anual" };
export type Period = keyof typeof periods;
const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine((v) => isValid(parseISO(v)), "Data inválida.");
export const planSchema = z
  .object({
    mode: z.enum(["compra", "locacao", "pendente"]),
    months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
    start: date,
    due: date,
  })
  .refine((v) => v.due >= v.start, "O primeiro vencimento deve ser na ativação ou depois.");
export type PlanRow = {
  tracker_mode?: string | null;
  plan_months?: number | null | undefined;
  plan_start?: string | null | undefined;
  plan_due?: string | null | undefined;
  plan_cents?: number | null | undefined;
};
export function nextDue(first: string, months: number, today: string) {
  if (!first || !isValid(parseISO(first)) || months <= 0) return "";
  const start = parseISO(first);
  const cycles = Math.max(
    0,
    Math.floor(differenceInCalendarMonths(parseISO(today), start) / months),
  );
  const at = (n: number) => format(addMonths(start, n * months), "yyyy-MM-dd");
  return at(cycles) < today ? at(cycles + 1) : at(cycles);
}
export function projected(line: PlanRow & { sale_cents: number | null }, month: string) {
  if (!line.plan_due || !line.plan_months) return line.sale_cents ?? 0;
  return nextDue(line.plan_due, line.plan_months, month + "-01").slice(0, 7) === month
    ? (line.plan_cents ?? 0)
    : 0;
}

// Guidance only. Never infer title or the obligation to return equipment from price.
export function ownershipHint(monthly: number, carrier = "") {
  if (/\binternacional\b/i.test(carrier))
    return "Chip internacional. Geralmente é compra. Confira o contrato do veículo.";
  if (monthly === 3990)
    return "R$ 39,90 pode ser compra com chip internacional ou locação por indicação da Star Proteção Veicular.";
  if (monthly >= 2500 && monthly <= 3500) return "Faixa habitual de compra. Confira o contrato.";
  if (monthly > 3990 && monthly <= 4990) return "Verifique se é compra com chip internacional.";
  if (monthly === 5990 || monthly === 7990) return "Valor habitual de locação regional sem indicação. Confira se o chip é comum.";
  return "Verifique o contrato antes de escolher compra ou locação.";
}
