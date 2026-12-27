import { z } from "zod";
import { fromZonedTime, formatInTimeZone } from "date-fns-tz";
import { addDays, format, parseISO, isValid } from "date-fns";
import { chipRowSchema } from "./chip-rules";
export const BUSINESS_HOURS = 72;
import { nationalHolidays } from "./national-holidays";
export { nationalHolidays, easterDate } from "./national-holidays";
export function businessDeadline(
  start: string,
  hours = BUSINESS_HOURS,
  overrides: Map<string, boolean> = new Map(),
): string {
  let cursor = new Date(start).getTime(),
    remaining = hours * 3600000;
  if (!Number.isFinite(cursor) || hours < 1 || hours > 10000)
    throw new Error("Data ou horas inválidas");
  for (let guard = 0; guard < 2000; guard++) {
    const day = formatInTimeZone(cursor, "America/Sao_Paulo", "yyyy-MM-dd");
    const nextDay = format(addDays(parseISO(day), 1), "yyyy-MM-dd");
    const boundary = fromZonedTime(`${nextDay}T00:00:00`, "America/Sao_Paulo").getTime();
    const weekday = parseISO(day).getDay();
    const holiday = overrides.get(day) ?? nationalHolidays(Number(day.slice(0, 4))).has(day);
    if (weekday !== 0 && weekday !== 6 && !holiday) {
      const available = boundary - cursor;
      if (remaining <= available) return new Date(cursor + remaining).toISOString();
      remaining -= available;
    }
    cursor = boundary;
  }
  throw new Error("Calendário sem dias úteis suficientes");
}
export const conferenceFilter = z.object({
  q: z.string().max(100).default(""),
  status: z.enum(["todos", "atrasados", "no_prazo"]).default("todos"),
  carrier: z.string().max(36).default(""),
  supplier: z.string().max(36).default(""),
  sort: z.enum(["prazo", "envio_desc", "linha"]).default("prazo"),
  page: z.number().int().min(0).max(100000).default(0),
});
export const conferenceSchema = z
  .object({
    chip: z.string().uuid(),
    revision: z.number().int().positive(),
    result: z.enum(["cancelado", "nao_cancelado", "reativar"]),
    activation: z.string().optional(),
    notes: z.string().trim().max(2000).default(""),
    confirm: z.literal(true),
  })
  .strict()
  .refine(
    (v) =>
      v.result !== "reativar" ||
      (!!v.activation &&
        /^\d{4}-\d{2}-\d{2}$/.test(v.activation) &&
        isValid(parseISO(v.activation))),
    "Informe a data efetiva de ativação.",
  );
export const holidaySchema = z
  .object({
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(
        (v) => isValid(parseISO(v)) && format(parseISO(v), "yyyy-MM-dd") === v,
        "Data inválida.",
      ),
    name: z.string().trim().min(2).max(120),
    active: z.boolean(),
    revision: z.number().int().min(0),
    calendarRevision: z.number().int().positive(),
  })
  .strict();
export const conferenceList = z.object({
  rows: z.array(
    chipRowSchema.extend({
      deadline: z.string(),
      remaining_seconds: z.number(),
      overdue_seconds: z.number(),
    }),
  ),
  total: z.number(),
  pending: z.number(),
  overdue: z.number(),
  calendarRevision: z.number(),
  serverNow: z.string(),
  pageSize: z.number(),
});
export type ConferenceRow = z.infer<typeof conferenceList>["rows"][number];
