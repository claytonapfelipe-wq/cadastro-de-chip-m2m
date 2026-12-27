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
    [
      new Date(Date.parse(easterDate(year)) - 2 * 86400000).toISOString().slice(0, 10),
      "Sexta-feira da Paixão",
    ],
  ]);
}
