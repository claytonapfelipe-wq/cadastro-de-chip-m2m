import { it, expect, vi } from "vitest";
import * as X from "@e965/xlsx";
import {
  detectColumns,
  invoiceSchema,
  invoiceWorkbook,
  readCharges,
  reconcile,
} from "@/lib/invoice";
import { parseWorkbook, parseCsv } from "@/lib/spreadsheet-import";
import { reviewInvoice } from "@/lib/api/reports.server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
const chip = {
  id: "chip",
  iccid: "00912345678901234567",
  msisdn: "5541999999999",
  status: "ativo" as const,
  cost_cents: 999,
  cancellation_effective_at: null,
};
const item = { row: 2, iccid: chip.iccid, phone: "", cents: 999 };
const input = {
  month: "2026-01",
  supplier: "774e297b-26bb-4abf-9901-2b8eea662ffe",
  charges: [item],
};
it("lê uma fatura Excel e reabre as duas abas sem arredondar identificadores", async () => {
  const book = X.utils.book_new();
  X.utils.book_append_sheet(
    book,
    X.utils.aoa_to_sheet([
      ["Resumo"],
      ["Valor cobrado (R$)", "ICCID"],
      [12.99, chip.iccid],
      ["R$ 1.234,56", "003"],
    ]),
    "Dados",
  );
  const grid = parseWorkbook(X.write(book, { type: "array", bookType: "xlsx" })).sheets[0]!.grid;
  const charges = readCharges(grid, 1, detectColumns(grid[1]!));
  expect(charges.map((c) => c.cents)).toEqual([1299, 123456]);
  const result = reconcile(charges, [chip]);
  expect(result[0]?.diff).toBe(300);
  expect(result[1]?.issues).toMatch(/Não localizada/);
  const file = X.read(await invoiceWorkbook(result, "=1+1", "2026-01"), { type: "array" });
  expect(file.SheetNames).toEqual(["Revisar", "Todas"]);
  const sheet = file.Sheets["Revisar"]!;
  expect(sheet["A2"]!.f).toBeUndefined();
  expect(sheet["D2"]!.v).toBe(chip.iccid);
  expect(sheet["I2"]!.v).toBe(3);
  expect(sheet["H3"]).toBeUndefined();
});
it("detecta duas cobranças do mesmo chip por identificadores diferentes", () => {
  const grid = parseCsv("ICCID;Linha;Mensalidade\n" + chip.iccid + ";;9,99\n;(41) 99999-9999;9,99");
  const rows = reconcile(readCharges(grid, 0, detectColumns(grid[0]!)), [chip]);
  expect(rows).toHaveLength(2);
  expect(rows.every((r) => r.issues.includes("duplicidade"))).toBe(true);
});
it("não escolhe um chip quando a linha é ambígua nem substitui um ICCID divergente", () => {
  const [a, b] = reconcile(
    [
      { ...item, iccid: "", phone: chip.msisdn },
      { ...item, phone: "123" },
    ],
    [chip, { ...chip, id: "b", iccid: "02" }],
  );
  expect(a?.issues).toMatch(/ambíguo/);
  expect(a?.cost).toBeNull();
  expect(b?.issues).toMatch(/divergente/);
});
it("distingue cancelamento, custo ausente, custo zero e cobrança regular", () => {
  expect(reconcile([item], [chip])[0]?.issues).toBe("");
  const row = reconcile(
    [item],
    [
      {
        ...chip,
        status: "cancelado",
        cost_cents: null,
        cancellation_effective_at: "2026-01-01T15:00:00Z",
      },
    ],
  )[0]!;
  expect(row.issues).toMatch(/Cancelados.*Custo ausente/);
  expect(row.cancelled).toContain("01/01/2026");
  expect(reconcile([item], [{ ...chip, cost_cents: 0 }])[0]?.diff).toBe(999);
});
it("recusa valores inválidos, fórmulas, ICCIDs arredondados e mapeamento duplicado", () => {
  const grid = parseCsv("ICCID;Valor\n009;errado");
  const map = detectColumns(grid[0]!);
  expect(() => readCharges(grid, 0, map)).toThrow(/Linha 2/);
  expect(() => readCharges(grid, 0, { ...map, amount: 0 })).toThrow(/diferentes/);
  grid[1]![1] = { value: 12, kind: "formula" };
  expect(() => readCharges(grid, 0, map)).toThrow(/fórmula/);
  grid[1]![0] = { value: 1e19, kind: "number" };
  expect(() => readCharges(grid, 0, map)).toThrow(/dígitos/);
  expect(invoiceSchema.safeParse({ ...input, month: "2026-13" }).success).toBe(false);
});
it("confere o administrador antes de consultar dados e audita sem gravar a fatura", async () => {
  let allowed = false;
  const urls: URL[] = [];
  const fetch = vi.fn(async (arg: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(arg));
    urls.push(u);
    if (u.pathname.endsWith("is_active_admin")) return Response.json(allowed);
    if (u.pathname.endsWith("suppliers")) return Response.json({ company_name: "Teste" });
    if (u.pathname.endsWith("chips")) {
      expect(u.searchParams.get("supplier_id")).toBe("eq." + input.supplier);
      return Response.json(u.searchParams.has("id") ? [] : [chip]);
    }
    expect(u.pathname).toMatch(/audit_log$/);
    expect(String(init?.body)).not.toContain(chip.iccid);
    return Response.json({id:42});
  });
  const db = createClient<Database>("https://example.test", "test", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await expect(reviewInvoice(db, db, "user", input)).rejects.toThrow(/administradores/);
  expect(urls).toHaveLength(1);
  allowed = true;
  expect((await reviewInvoice(db, db, "user", input)).rows[0]?.issues).toBe("");
  expect(urls.at(-1)?.pathname).toMatch(/audit_log$/);
});
