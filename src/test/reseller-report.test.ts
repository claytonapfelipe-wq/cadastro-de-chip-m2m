import { it, expect } from "vitest";
import * as X from "@e965/xlsx";
import { gerarRelatorioXlsx, reportWarning } from "@/lib/reseller-report";
import type { MonthlyReport } from "@/lib/reseller-report-types";
const report = {
  competencia: "2026-12",
  revendedor: { nome: "Revenda" },
  periodo: { de: "2026-12-01", ate: "2026-12-31" },
  emissao: { data: "2026-12-15" },
  resumo_linhas: { total: 1 },
  ordem_servico: { itens: [], total_cents: 274760 },
  movimento_veiculos: [],
  cancelamentos: [],
  linhas: [
    { iccid: "00001111222233334444", situacao: "ativo", custo_cents: 12345, venda_cents: 98765 },
  ],
} as unknown as MonthlyReport;
it("confere competência, situação e valor em centavos", () => {
  const invoice = { status: "aberta", competence: "2026-12", total_cents: 274760 };
  expect(reportWarning(report, "2026-12", invoice)).toBe("");
  expect(reportWarning(report, "2026-12")).toBe("");
  expect(reportWarning(report, "2026-11", invoice)).toMatch(/Competência/);
  expect(reportWarning(report, "2026-12", { ...invoice, status: "cancelada" })).toMatch(
    /cancelada/,
  );
  expect(reportWarning(report, "2026-12", { ...invoice, total_cents: 274761 })).toMatch(
    /fatura registra/,
  );
});
it("protege custos e valores internos nas duas abas do Excel e mantém ICCID como texto", async () => {
  const file = await gerarRelatorioXlsx(report);
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
  const book = X.read(buffer, { type: "array" });
  expect(book.SheetNames).toEqual(["Relatório", "Linhas"]);
  for (const sheet of book.SheetNames) {
    const csv = X.utils.sheet_to_csv(book.Sheets[sheet]!);
    expect(csv).toContain("00001111222233334444");
    expect(csv).not.toMatch(/\bCusto\b|\bVenda\b|123,45|987,65/i);
  }
});
it("exige nova consulta ao fechar uma prévia e identifica a origem", async () => {
  const { reportOrigin } = await import("@/lib/reseller-report");
  const invoice = { status: "aberta", competence: report.competencia, total_cents: 274760 };
  expect(reportWarning({ ...report, origem: "previa" }, report.competencia, invoice)).toMatch(/mudou/);
  expect(reportOrigin({ ...report, origem: "legado" })).toMatch(/dados atuais/);
  expect(reportOrigin({ ...report, origem: "fechado", vencimento: "2026-12-25" }))
    .toBe("Fechamento arquivado · Vencimento 25/12/2026");
});

it("gera resumo e PDF detalhado de uma revenda com 134 linhas", async()=>{
  const {gerarResumoPdf,gerarRelatorioPdf}=await import("@/lib/reseller-report");
  const {PDFDocument}=await import("pdf-lib");
  const sample={...report,linhas:Array.from({length:134},()=>report.linhas[0]!),origem:"fechado" as const,vencimento:"2026-12-25"};
  for(const make of [gerarResumoPdf,gerarRelatorioPdf]){
    const blob=await make(sample);
    const bytes=await new Promise<ArrayBuffer>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result as ArrayBuffer);
      reader.onerror=reject;
      reader.readAsArrayBuffer(blob);
    });
    const doc=await PDFDocument.load(new Uint8Array(bytes));
    if(make===gerarResumoPdf) expect(doc.getPageCount()).toBe(1);
    else expect(doc.getPageCount()).toBeGreaterThan(1);
  }
});
