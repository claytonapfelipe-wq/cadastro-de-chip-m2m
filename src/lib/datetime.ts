const fmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Formata um timestamptz como dd/MM/yyyy HH:mm no fuso America/Sao_Paulo. */
export function formatDateTimeBR(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts["day"]}/${parts["month"]}/${parts["year"]} ${parts["hour"]}:${parts["minute"]}`;
}

/**
 * Data e hora separadas, com segundos — para o relógio do topo.
 * O dono pediu "data em cima, hora embaixo".
 */
export function agoraDataHora(value: Date): { data: string; hora: string } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
      .formatToParts(value)
      .map((p) => [p.type, p.value]),
  );
  return {
    data: `${partes["day"]}/${partes["month"]}/${partes["year"]}`,
    hora: `${partes["hour"]}:${partes["minute"]}:${partes["second"]}`,
  };
}
