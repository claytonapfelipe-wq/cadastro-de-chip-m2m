import { describe, it, expect } from "vitest";
import {
  businessDeadline,
  nationalHolidays,
  easterDate,
  BUSINESS_HOURS,
  conferenceSchema,
} from "@/lib/conference-rules";
describe("72 horas úteis em São Paulo", () => {
  it("conta 24 horas por dia útil, ignorando fim de semana", () => {
    expect(BUSINESS_HOURS).toBe(72);
    expect(businessDeadline("2026-11-27T15:00:00Z")).toBe("2026-12-02T15:00:00.000Z");
  });
  it("ignora feriado nacional e ano novo", () => {
    expect(businessDeadline("2026-12-31T15:00:00Z")).toBe("2027-01-06T15:00:00.000Z");
  });
  it("início em sábado aguarda segunda, sem expediente fixo", () => {
    expect(businessDeadline("2026-11-28T15:00:00Z")).toBe("2026-12-03T03:00:00.000Z");
  });
  it("Sexta da Paixão é calculada para anos futuros; facultativos não entram", () => {
    expect(easterDate(2030)).toBe("2030-04-21");
    expect(nationalHolidays(2030).has("2030-04-19")).toBe(true);
    expect(nationalHolidays(2026).has("2026-02-17")).toBe(false);
  });
  it("revisão de feriado recalcula prazo", () => {
    expect(businessDeadline("2026-11-27T15:00:00Z", 72, new Map([["2026-11-30", true]]))).toBe(
      "2026-12-03T15:00:00.000Z",
    );
  });
  it("conferência exige confirmação e reativação exige data", () => {
    const f = { chip: crypto.randomUUID(), revision: 2, result: "nao_cancelado", confirm: true };
    expect(conferenceSchema.safeParse(f).success).toBe(true);
    expect(conferenceSchema.safeParse({ ...f, confirm: false }).success).toBe(false);
    expect(conferenceSchema.safeParse({ ...f, result: "reativar" }).success).toBe(false);
  });
});
