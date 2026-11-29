import { describe, expect, it } from "vitest";
import { can } from "@/lib/user-rules";
import { filterSuppliers, normalizeName, supplierSchema } from "@/lib/supplier-rules";

const base = { contact_name: null, phone: null, email: null, carrier_ids: [] as string[] };
const rows = [
  {
    ...base,
    id: "1",
    company_name: "Beta",
    active: true,
    updated_at: "2026-01-01",
    carrier_ids: ["v"],
  },
  {
    ...base,
    id: "2",
    company_name: "alfa",
    active: false,
    updated_at: "2026-03-01",
    email: "x@alfa.com",
  },
  {
    ...base,
    id: "3",
    company_name: "Gama",
    active: true,
    updated_at: "2026-02-01",
    carrier_ids: ["v", "c"],
  },
];

describe("fornecedores", () => {
  it("administrador e colaborador podem editar fornecedores", () => {
    expect(can("administrador", "fornecedores.editar")).toBe(true);
    expect(can("colaborador", "fornecedores.editar")).toBe(true);
    expect(can(null, "fornecedores.editar")).toBe(false);
  });
  it("normaliza nomes ignorando maiúsculas e espaços", () => {
    expect(normalizeName("  Algar   VIVO ")).toBe(normalizeName("algar vivo"));
  });
  it("exige nome da empresa e valida e-mail", () => {
    expect(supplierSchema.safeParse({ company_name: " " }).success).toBe(false);
    expect(supplierSchema.safeParse({ company_name: "Ok", email: "ruim" }).success).toBe(false);
    expect(supplierSchema.parse({ company_name: "Ok", email: "" }).email).toBeNull();
  });
  it("filtra por status, operadora e busca", () => {
    expect(filterSuppliers(rows, { status: "ativos" }).map((r) => r.id)).toEqual(["1", "3"]);
    expect(filterSuppliers(rows, { status: "inativos" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterSuppliers(rows, { carrier: "c" }).map((r) => r.id)).toEqual(["3"]);
    expect(filterSuppliers(rows, { q: "ALFA.COM" }).map((r) => r.id)).toEqual(["2"]);
  });
  it("ordena por nome e por atualização", () => {
    expect(filterSuppliers(rows, {}).map((r) => r.id)).toEqual(["2", "1", "3"]);
    expect(filterSuppliers(rows, { sort: "nome_desc" }).map((r) => r.id)).toEqual(["3", "1", "2"]);
    expect(filterSuppliers(rows, { sort: "atualizado" }).map((r) => r.id)).toEqual(["2", "3", "1"]);
  });
});
