import type { ChipRow } from "./chip-rules";
import type { Customer } from "./customer-rules";

type Person = Pick<Customer, "id" | "name" | "active">;
type Client = Omit<Customer, "revision" | "chip_count">;
type Line = Pick<ChipRow, "id" | "msisdn" | "iccid" | "status" | "imei"> & {
  client_id: string | null;
  reseller_id: string | null;
  vehicle_plate: string | null;
};
export const categories = {
  clientes: "Possíveis clientes duplicados",
  imei: "IMEIs repetidos",
  placa: "Placas repetidas",
  vinculo: "Vínculos inconsistentes",
  cancelado: "Canceladas com titular",
};
export type Category = keyof typeof categories;
export function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}
function groups<T>(rows: T[], key: (row: T) => string) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const group = map.get(k);
    if (group) group.push(row);
    else map.set(k, [row]);
  }
  return [...map.values()].filter((g) => g.length > 1);
}
function phone(value: string) {
  const n = value.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return /^\d{10,11}$/.test(n) ? n : "";
}
export function reviewRecords(customers: Client[], lines: Line[], resellers: Person[]) {
  const clients = new Map(customers.map((c) => [c.id, c]));
  const sellers = new Map(resellers.map((c) => [c.id, c]));
  function describe(l: Line) {
    return {
      ...l,
      client: l.client_id ? (clients.get(l.client_id)?.name ?? null) : null,
      reseller: l.reseller_id ? (sellers.get(l.reseller_id)?.name ?? null) : null,
    };
  }
  const results: {
    category: Category;
    reason: string;
    customers: Pick<Client, "id" | "name" | "document" | "active">[];
    lines: ReturnType<typeof describe>[];
  }[] = [];
  const matches = new Map<string, number>();
  function duplicates(reason: string, key: (c: Client) => string) {
    for (const group of groups(customers, key)) {
      const ids = group.map((c) => c.id).join(",");
      const index = matches.get(ids);
      if (index !== undefined) {
        results[index]!.reason += " · " + reason;
        continue;
      }
      matches.set(ids, results.length);
      results.push({
        category: "clientes",
        reason,
        customers: group.map(({ id, name, document, active }) => ({ id, name, document, active })),
        lines: [],
      });
    }
  }
  duplicates("Mesmo CPF ou CNPJ", (c) => {
    const doc = c.document.replace(/\D/g, "");
    return [11, 14].includes(doc.length) ? doc : "";
  });
  duplicates("Mesmo nome e telefone", (c) => {
    const n = normalizeText(c.name),
      p = phone(c.phone);
    return n && p ? n + ":" + p : "";
  });
  duplicates("Mesmo nome e e-mail", (c) => {
    const n = normalizeText(c.name),
      e = c.email.trim().toLowerCase();
    return n && e.includes("@") ? n + ":" + e : "";
  });
  const current = lines.filter((l) => l.status !== "descartado");
  for (const category of ["imei", "placa"] as const) {
    for (const group of groups(current, (l) =>
      normalizeText((category === "imei" ? l.imei : l.vehicle_plate) ?? ""),
    )) {
      results.push({
        category,
        reason: category === "imei" ? "Mesmo IMEI" : "Mesma placa",
        customers: [],
        lines: group.map(describe),
      });
    }
  }
  for (const l of lines) {
    if (!l.client_id && !l.reseller_id) continue;
    const issues: string[] = [];
    if (l.client_id && l.reseller_id) issues.push("Cliente e revendedor na mesma linha");
    if (l.client_id && !clients.get(l.client_id)?.active)
      issues.push(clients.has(l.client_id) ? "Cliente inativo" : "Cliente não localizado");
    if (l.reseller_id && !sellers.get(l.reseller_id)?.active)
      issues.push(sellers.has(l.reseller_id) ? "Revendedor inativo" : "Revendedor não localizado");
    if (l.status === "descartado") issues.push("Linha descartada com titular");
    if (issues.length)
      results.push({
        category: "vinculo",
        reason: issues.join(" · "),
        customers: [],
        lines: [describe(l)],
      });
    if (l.status === "cancelado")
      results.push({
        category: "cancelado",
        reason: "Confira se o vínculo deve ser mantido",
        customers: [],
        lines: [describe(l)],
      });
  }
  return results;
}
