import { describe, expect, it } from "vitest";

/**
 * A regra real mora no banco (is_dia_util, proximo_horario_tarefa) e foi
 * conferida lá. Aqui fixamos o mesmo comportamento para a tela e para quem
 * mexer no código depois.
 */
const FERIADOS_ARAUCARIA = ["02-11", "10-30"]; // Aniversário e Padroeira

function easter(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

function isFeriado(d: Date): boolean {
  const mmdd = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (FERIADOS_ARAUCARIA.includes(mmdd)) return true;
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  if (fixos.includes(mmdd)) return true;
  const pascoa = easter(d.getFullYear());
  const sexta = new Date(pascoa); sexta.setDate(pascoa.getDate() - 2);
  const corpus = new Date(pascoa); corpus.setDate(pascoa.getDate() + 60);
  const mesmo = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  return mesmo(d, sexta) || mesmo(d, corpus);
}

function isDiaUtil(d: Date): boolean {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5 && !isFeriado(d);
}

describe("jornada de trabalho", () => {
  it("sábado e domingo não são dias úteis", () => {
    expect(isDiaUtil(new Date(2026, 11, 12))).toBe(false); // sábado
    expect(isDiaUtil(new Date(2026, 11, 13))).toBe(false); // domingo
  });

  it("terça comum é dia útil", () => {
    expect(isDiaUtil(new Date(2026, 11, 8))).toBe(true);
  });

  it("11 de fevereiro é feriado em Araucária (aniversário)", () => {
    expect(isFeriado(new Date(2026, 1, 11))).toBe(true);
    expect(isDiaUtil(new Date(2027, 1, 11))).toBe(false);
  });

  it("30 de outubro é feriado em Araucária (padroeira)", () => {
    expect(isFeriado(new Date(2026, 9, 30))).toBe(true);
  });

  it("Natal e Corpus Christi são feriado", () => {
    expect(isFeriado(new Date(2026, 11, 25))).toBe(true);
    expect(isFeriado(new Date(2026, 5, 4))).toBe(true); // Corpus Christi 2026
  });

  it("Sexta-feira da Paixão é feriado", () => {
    expect(isFeriado(new Date(2026, 3, 3))).toBe(true);
  });
});
