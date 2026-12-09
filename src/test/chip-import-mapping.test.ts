import {describe,it,expect} from "vitest";
import type {ImportCell} from "@/lib/import-rules";
import {detectChipMapping,mapChipColumn,validateChipMapping,chipMappingSamples} from "@/lib/chip-import-mapping";
import {valorDeCustoAusente,normalizeNegotiatedValue} from "@/lib/chip-import-preview";
const cell=(value:string):ImportCell=>({kind:"text",value});
const header=["ICCID","Linha (MSISDN)","Fornecedor","Operadora","Data de Pedido","Plano","Valor Negociado","APN","Cliente","Extra"].map(cell);
describe("Mapeamento de importação",()=>{
 it("detecta aliases e novos campos",()=>expect(detectChipMapping(header)).toEqual({iccid:0,msisdn:1,supplier_id:2,carrier_id:3,purchase_date:4,plan_name:5,negotiated_value:6,apn:7,customer:8}));
 it("exige os quatro campos obrigatórios",()=>{expect(validateChipMapping(header,{})).toHaveLength(4);expect(validateChipMapping(header,detectChipMapping(header))).toEqual([]);});
 it("permite ignorar e remapear",()=>{const m=mapChipColumn(detectChipMapping(header),0,"ignore");expect(m.iccid).toBeUndefined();expect(validateChipMapping(header,m)).toContain("Mapeie o campo obrigatório: ICCID.");expect(mapChipColumn(m,9,"iccid").iccid).toBe(9);});
 it("não mapeia automaticamente cabeçalhos duplicados",()=>expect(detectChipMapping([cell("ICCID"),cell("ICCID")])).toEqual({iccid:0}));
 it("rejeita índices inválidos e repetidos",()=>expect(validateChipMapping(header,{...detectChipMapping(header),iccid:2,apn:100})).toHaveLength(2));
 it("preserva valor textual e posição original na amostra",()=>{const rows=chipMappingSamples([header,[cell("000123")],[cell("")],[cell("000456")]],1,{iccid:0});expect(rows.map(r=>[r.row,r.values[0]?.value])).toEqual([[2,"000123"],[4,"000456"]]);});
});

describe("Coluna de custo dos fornecedores",()=>{
 it("reconhece Mensalidade (Meta Telecon e M2Data) como valor de custo",()=>{
  const head=["ICCID","Simcard","Ativacao","Mensalidade","Credito","Data Ativacao"].map(cell);
  expect(detectChipMapping(head).negotiated_value).toBe(3);
 });
 it("reconhece VALOR NEGOCIADO da plataforma Arya",()=>{
  const head=["ICCID","NUMERO","IMEI","STATUS","VALOR NEGOCIADO","OPERADORA"].map(cell);
  expect(detectChipMapping(head).negotiated_value).toBe(4);
 });
 it("não confunde VALOR EXCEDIDO com o custo da linha",()=>{
  const head=["ICCID","VALOR EXCEDIDO","VALOR NEGOCIADO"].map(cell);
  expect(detectChipMapping(head).negotiated_value).toBe(2);
 });
});
describe("Valor de custo vazio não derruba a linha",()=>{
 it("trata o traço que a Arya exporta como ausência de custo",()=>{
  expect(valorDeCustoAusente(" - ")).toBe(true);
  expect(valorDeCustoAusente("-")).toBe(true);
  expect(valorDeCustoAusente("")).toBe(true);
  expect(valorDeCustoAusente("0,00")).toBe(false);
 });
 it("converte os formatos reais das planilhas",()=>{
  expect(normalizeNegotiatedValue("6,82")).toBe("6.82");
  expect(normalizeNegotiatedValue("4,9")).toBe("4.9");
  expect(normalizeNegotiatedValue("R$ 12,50")).toBe("12.50");
  expect(normalizeNegotiatedValue("1.234,56")).toBe("1234.56");
  expect(normalizeNegotiatedValue(" - ")).toBeNull();
  // zero é convertido normalmente; quem descarta o custo zerado é prepareChipRows
  expect(normalizeNegotiatedValue("0,00")).toBe("0.00");
 });
 it("recusa texto que não é dinheiro",()=>{
  expect(()=>normalizeNegotiatedValue("abc")).toThrow(/custo/i);
 });
});
