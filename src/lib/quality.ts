import { normalizeDocument, validDocument } from "./customer-rules";
import { validPhone } from "./customer-profile";
import type { ChipRow } from "./chip-rules";
import type { Customer } from "./customer-rules";

type Person = Pick<Customer, "id" | "name" | "active">;
type Client = Omit<Customer, "revision" | "chip_count">;
type Line = Pick<ChipRow, "id" | "msisdn" | "iccid" | "status" | "imei"> & {
  sale_cents?: number | null;
  client_id: string | null;
  reseller_id: string | null;
  vehicle_plate: string | null;
};
export const fieldLabels = {
  name: "nome",
  document: "CPF/CNPJ",
  phone: "telefone",
  email: "e-mail",
  cep: "CEP",
  logradouro: "logradouro",
  numero: "número",
  bairro: "bairro",
  cidade: "cidade",
  uf: "UF",
  pais: "país",
} as const;
export type ReviewField = keyof typeof fieldLabels;
export const chipFields = { sale: "Mensalidade", vehicle_plate: "Placa", imei: "IMEI" } as const;
export type ChipField = keyof typeof chipFields;
export function chipIssues(
  line: Pick<
    ChipRow,
    "status" | "client_id" | "reseller_id" | "sale_cents" | "vehicle_plate" | "imei"
  >,
  active: boolean,
): ChipField[] {
  if (line.status !== "ativo" || !line.client_id || line.reseller_id || !active) return [];
  const fields: ChipField[] = [];
  if ((line.sale_cents ?? 0) <= 0) fields.push("sale");
  if (!line.vehicle_plate?.trim()) fields.push("vehicle_plate");
  if (!line.imei?.trim()) fields.push("imei");
  return fields;
}
export const categories = {
  cadastro: "Clientes incompletos",
  mensalidade: "Sem mensalidade",
  veiculo: "Sem placa ou IMEI",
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
export function customerIssues(c: Client): ReviewField[] {
  if (!c.active) return [];
  const missing: ReviewField[] = [];
  if (!c.name.trim()) missing.push("name");
  if (!validDocument(c.document)) missing.push("document");
  if (!validPhone(c.phone)) missing.push("phone");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) missing.push("email");
  if (!/^\d{8}$/.test(c.cep ?? "")) missing.push("cep");
  for (const field of ["logradouro", "numero", "bairro", "cidade", "uf", "pais"] as const)
    if (!c[field]?.trim()) missing.push(field);
  return missing;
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
    missing?: ReviewField[];
    activeLines?: number;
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
    const doc = normalizeDocument(c.document);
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
  const activeLines = new Map<string, number>();
  for (const l of lines)
    if (l.status === "ativo" && l.client_id)
      activeLines.set(l.client_id, (activeLines.get(l.client_id) ?? 0) + 1);
  const incomplete: typeof results = [];
  for (const c of customers) {
    const missing = customerIssues(c);
    if (missing.length)
      incomplete.push({
        category: "cadastro",
        missing,
        activeLines: activeLines.get(c.id) ?? 0,
        reason: "Conferir " + missing.map((k) => fieldLabels[k]).join(", "),
        customers: [{ id: c.id, name: c.name, document: c.document, active: c.active }],
        lines: [],
      });
  }
  results.push(
    ...incomplete.sort(
      (a, b) =>
        (b.activeLines ?? 0) - (a.activeLines ?? 0) ||
        a.customers[0]!.name.localeCompare(b.customers[0]!.name, "pt-BR"),
    ),
  );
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
    const fields = chipIssues(
      { ...l, sale_cents: l.sale_cents ?? null },
      !!l.client_id && !!clients.get(l.client_id)?.active,
    );
    if (fields.length) {
      if (fields.includes("sale"))
        results.push({
          category: "mensalidade",
          reason: "Linha ativa vinculada sem valor mensal de venda",
          customers: [],
          lines: [describe(l)],
        });
      const missing = [
        fields.includes("vehicle_plate") && "placa",
        fields.includes("imei") && "IMEI",
      ].filter(Boolean);
      if (missing.length)
        results.push({
          category: "veiculo",
          reason: "Conferir " + missing.join(" e "),
          customers: [],
          lines: [describe(l)],
        });
    }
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

export const freePageSize = 15;
export function isUnlinked(line: Line) {
  return line.status === "ativo" && !line.client_id && !line.reseller_id;
}
