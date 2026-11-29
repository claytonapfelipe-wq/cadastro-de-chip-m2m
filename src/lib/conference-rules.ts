import { z } from "zod";
import { fromZonedTime, formatInTimeZone } from "date-fns-tz";
import { addDays, format, parseISO, isValid } from "date-fns";
import { chipRowSchema } from "./chip-rules";
export const BUSINESS_HOURS = 72;
export function easterDate(year: number): string {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
export function nationalHolidays(year: number): Map<string, string> {
  const values = [
    ["01-01", "Confraternização Universal"],
    ["04-21", "Tiradentes"],
    ["05-01", "Dia do Trabalho"],
    ["09-07", "Independência do Brasil"],
    ["10-12", "Nossa Senhora Aparecida"],
    ["11-02", "Finados"],
    ["11-15", "Proclamação da República"],
    ...(year >= 2024 ? [["11-20", "Consciência Negra"]] : []),
    ["12-25", "Natal"],
  ];
  return new Map([
    ...values.map(([d, n]) => [`${year}-${d}`, n ?? ""] as [string, string]),
    [format(addDays(parseISO(easterDate(year)), -2), "yyyy-MM-dd"), "Sexta-feira da Paixão"],
  ]);
}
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
