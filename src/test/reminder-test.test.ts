import { expect, it } from "vitest";
import { lembreteDeTeste } from "@/lib/reminder-test";

it.each([
  ["2026-12-25T16:30:00Z", "2026-12-25", "13:35"],
  ["2026-12-25T16:30:59Z", "2026-12-25", "13:36"],
  ["2027-01-01T02:55:00Z", "2027-01-01", "00:00"],
  ["2028-03-01T02:52:00Z", "2028-02-29", "23:57"],
])("prepara um único aviso a partir de %s no horário de São Paulo", (instant, date, time) => {
  expect(lembreteDeTeste(Date.parse(instant))).toMatchObject({
    due_date: date,
    remind_time: time,
    repeat: "uma_vez",
    reminder_limit: "1",
  });
});
