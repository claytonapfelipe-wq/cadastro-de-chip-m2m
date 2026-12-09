import {CHIP_MAPPING_FIELDS,type ChipColumnMapping,type ChipMappingField} from "./chip-import-mapping";
import {identifierCell,textCell,type ImportCell} from "./import-rules";
import {dateCell,type ImportOptions} from "./spreadsheet-import";
import {normalizeName} from "./supplier-rules";
export const MAX_IMPORT_RECORDS=8000;
export const IMPORT_BATCH_SIZE=200;
export type RawImportRow={record_number:number;row_number:number;raw_data:Record<string,string|null>};
export type PreparedImportRow={envelope:RawImportRow;original:Record<string,string>;localErrors:string[]};
export type ValidatedImportRow={record_number:number;row_number:number;batch_number:number;validation_status:"valido"|"invalido"|"pendente";validation_errors:string[];validation_warnings:string[];normalized_data:Record<string,unknown>|null};
export type PreviewStatus="valido"|"invalido"|"duplicado";
const dateFields=new Set<ChipMappingField>(["purchase_date","activation_date","activation_deadline_override","reactivation_date"]);
const timestampFields=new Set<ChipMappingField>(["cancellation_sent_at","cancellation_effective_at","reactivation_requested_at","last_connection_at"]);
const identifierFields=new Set<ChipMappingField>(["iccid","msisdn","imei"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// O painel Arya exporta "VALOR NEGOCIADO" como " - " quando não há valor
// combinado. Isso é ausência de custo, não erro: a linha entra e o custo
// fica pendente, em vez de o chip inteiro ser recusado.
const VALOR_VAZIO=/^(?:-+|—+)?$/;
export function valorDeCustoAusente(value:string):boolean{
 return VALOR_VAZIO.test(value.trim().replace(/^R\$\s*/i,"").replace(/\s/g,""));
}
// "12,50", "12.50", "R$ 12,50" e "1.234,56" viram "12.50"/"1234.56".
export function normalizeNegotiatedValue(value:string):string|null{
 const v=value.trim().replace(/^R\$\s*/i,"").replace(/\s/g,"");
 if(valorDeCustoAusente(v))return null;
 if(/^\d{1,10}(?:[.,]\d{1,2})?$/.test(v))return v.replace(",",".");
 if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(v))return v.replace(/\./g,"").replace(",",".");
 if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(v))return v.replace(/,/g,"");
 throw new Error("Valor de custo inválido. Use 9,90 ou 9.90.");
}
export function prepareChipRows(grid:ImportCell[][],headerRow:number,mapping:ChipColumnMapping,options:ImportOptions):PreparedImportRow[]{
 const rows:PreparedImportRow[]=[];
 for(let i=headerRow;i<grid.length;i++){
  const cells=grid[i]??[];
  if(!cells.some(c=>c.kind==="formula"||c.kind==="error"||String(c.value??"").trim()))continue;
  if(rows.length>=MAX_IMPORT_RECORDS)throw new Error("A importação suporta até 8.000 registros por arquivo. Divida a planilha.");
  const raw:Record<string,string|null>={},original:Record<string,string>={},localErrors:string[]=[];
  for(const [field,label] of CHIP_MAPPING_FIELDS){
   const index=mapping[field];if(index===undefined)continue;
   const cell=cells[index];
   original[field]=cell?.kind==="formula"?"[Fórmula]":cell?.kind==="error"?"[Erro]":String(cell?.formatted??cell?.value??"");
   try{
    let v=identifierFields.has(field)?identifierCell(cell):dateFields.has(field)?dateCell(cell):timestampFields.has(field)?dateCell(cell,true):textCell(cell);
    if(!v)continue;
    if(field==="supplier_id"){
     const found=options.suppliers.filter(s=>s.active&&(uuid.test(v)?s.id.toLowerCase()===v.toLowerCase():normalizeName(s.company_name)===normalizeName(v)));
     if(found.length!==1)throw new Error("Fornecedor não encontrado, inativo ou ambíguo.");
     v=found[0]!.id;
    }
    if(field==="carrier_id"){
     const found=options.carriers.filter(c=>c.active&&(uuid.test(v)?c.id.toLowerCase()===v.toLowerCase():normalizeName(c.name)===normalizeName(v)));
     if(found.length!==1)throw new Error("Operadora não encontrada, inativa ou ambígua.");
     v=found[0]!.id;
    }
    if(field==="negotiated_value"){
     // Custo ausente (" - ", "0,00") entra em branco em vez de derrubar a linha.
     const custo=normalizeNegotiatedValue(cell?.kind==="number"?String(cell.value):v);
     if(custo===null||Number(custo)===0)continue;
     v=custo;
    }
    if(field==="status")v=v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g,"_");
    if(field==="apn"&&!/^[A-Za-z0-9.-]*$/.test(v)){original[field]="[APN inválida omitida]";throw new Error("APN contém caracteres não permitidos.");}
    raw[field]=v;
   }catch(e){localErrors.push(label+": "+(e instanceof Error?e.message:"Valor inválido."));}
  }
  // Uma linha que falhou na conversão não pode ser importada parcialmente.
  // Enviar ICCID nulo força a rejeição pelo servidor, mantendo posição e erros locais.
  if(localErrors.length)raw["iccid"]=null;
  if(new TextEncoder().encode(JSON.stringify(raw)).length>11000){localErrors.push("Registro excede o limite de dados por linha.");for(const k of Object.keys(raw))delete raw[k];raw["iccid"]=null;}
  rows.push({envelope:{record_number:rows.length+1,row_number:i+1,raw_data:raw},original,localErrors});
 }
 if(!rows.length)throw new Error("Nenhum registro encontrado após o cabeçalho.");
 return rows;
}
export function previewStatus(row:ValidatedImportRow,localErrors:string[]=[]):PreviewStatus{
 if(row.validation_status!=="valido"||localErrors.length)return "invalido";
 return row.validation_warnings.some(w=>w.startsWith("ICCID duplicado"))?"duplicado":"valido";
}
export function summarizePreview(rows:ValidatedImportRow[],prepared:PreparedImportRow[]){
 const summary={total:rows.length,valido:0,invalido:0,duplicado:0};
 for(const row of rows)summary[previewStatus(row,prepared[row.record_number-1]?.localErrors??[])]++;
 return summary;
}
