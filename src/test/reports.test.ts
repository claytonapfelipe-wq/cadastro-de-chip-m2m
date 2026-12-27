import { describe, it, expect } from "vitest";
import { read } from "@e965/xlsx";
import {
  financialReport,
  reportFilter,
  table,
  workbook,
  type Filter,
  type ReportLine,
} from "@/lib/reports";
const f: Filter = { kind: "clientes", q: "", from: "", to: "" };
const l: ReportLine = {
  id: "1",
  iccid: "001234567890123456789",
  msisdn: "0041",
  cost_cents: 1599,
  sale_cents: 1999,
  client_id: "a",
  reseller_id: null,
  supplier_id: "s",
  carrier_id: "o",
  supplier: "São José",
  carrier: "Rede",
  status: "ativo",
};
const names = new Map([
  ["a", "Ana"],
  ["b", "Bia"],
]);
describe("relatórios gerenciais", () => {
  it("filtra antes de somar e não calcula margem quando faltam valores", () => {
    const lines = [l, { ...l, id: "2", client_id: "b", sale_cents: null }];
    expect(financialReport(f, lines, names).total).toEqual(["Total", 2, 1, 0, 1999, 3198, null]);
    expect(financialReport({ ...f, q: "ana" }, lines, names).total).toEqual([
      "Total",
      1,
      0,
      0,
      1999,
      1599,
      400,
    ]);
  });
  it("separa operadoras e restringe o custo ao estoque do painel", () => {
    const r = financialReport(
      { ...f, kind: "custos", q: "sao jose" },
      [
        l,
        { ...l, status: "aguardando_ativacao", cost_cents: null },
        { ...l, carrier_id: "outra" },
        { ...l, status: "cancelado" },
      ],
      names,
    );
    expect(r.rows.length).toBe(2);
    expect(r.total).toEqual(["Total", null, 3, 1, 3198]);
  });
  it("grava e reabre Excel com identificadores de texto, valores numéricos e totais", async () => {
    const filter: Filter = { ...f, kind: "ociosas" };
    const r = financialReport(
      filter,
      [
        l,
        { ...l, client_id: null, supplier: "=1+1" },
        { ...l, client_id: null, reseller_id: "rev" },
      ],
      names,
    );
    expect(r.rows).toHaveLength(1);
    const book = read(await workbook(r, filter, "01/01/2026"), { type: "array" });
    expect(book.SheetNames).toEqual(["Dados", "Critérios"]);
    const sheet = book.Sheets["Dados"]!;
    expect(sheet["A2"]!.v).toBe(l.iccid);
    expect(sheet["B2"]!.v).toBe("0041");
    expect(sheet["C2"]!.f).toBeUndefined();
    expect(sheet["C2"]!.t).toBe("s");
    expect(sheet["E2"]!.v).toBe(15.99);
    expect(sheet["F3"]!.v).toBe(191.88);
  });
  it("mantém o grupo completo ao localizar um cadastro", () => {
    const r = table(
      { ...f, kind: "qualidade", q: "Bia" },
      ["Grupo", "Nome"],
      [
        [1, "Ana"],
        [1, "Bia"],
        [2, "Cris"],
      ],
      "",
    );
    expect(r.rows).toHaveLength(2);
  });
  it("valida datas e permite períodos de um único dia", () => {
    expect(
      reportFilter.safeParse({ ...f, kind: "eventos", from: "2026-02-28", to: "2026-02-28" })
        .success,
    ).toBe(true);
    expect(
      reportFilter.safeParse({ ...f, kind: "eventos", from: "2026-02-28", to: "2026-02-01" })
        .success,
    ).toBe(false);
  });
});
