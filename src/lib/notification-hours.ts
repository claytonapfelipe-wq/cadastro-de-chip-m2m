import { nationalHolidays } from "./national-holidays.ts";

const local = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

// Zero bloqueia o envio. O Firebase não deve conservar mensagens depois das 18h.
export function notificationTTL(now = new Date()): number {
  const parts = Object.fromEntries(
    local.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const day = `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
  const weekday = new Date(day).getUTCDay();
  if (
    weekday === 0 ||
    weekday === 6 ||
    day.endsWith("-02-11") ||
    nationalHolidays(Number(parts["year"])).has(day) ||
    Number(parts["hour"]) < 9
  )
    return 0;
  const remaining =
    (18 - Number(parts["hour"])) * 3600 - Number(parts["minute"]) * 60 - Number(parts["second"]);
  return Math.max(0, Math.min(300, remaining - 1));
}
