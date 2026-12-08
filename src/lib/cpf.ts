/** Mostra o CPF no formato 000.000.000-00 sem inventar dígitos. */
export function formatCpf(cpf: string | null | undefined): string {
  const d = (cpf ?? "").replace(/[^0-9]/g, "");
  if (d.length !== 11) return cpf ?? "";
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
