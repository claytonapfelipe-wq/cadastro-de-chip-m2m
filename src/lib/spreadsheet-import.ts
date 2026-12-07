import Papa from "papaparse";
import * as XLSX from "@e965/xlsx";
import {IMPORT_LIMITS,identifierCell,textCell,dateText,importRowSchema,type ImportCell,type ImportGrid,type ImportMapping,type ImportRow} from "./import-rules";
import {normalizeName} from "./supplier-rules";
export function parseCsv(text:string):ImportCell[][] {
 const r=Papa.parse<string[]>(text,{dynamicTyping:false,skipEmptyLines:'greedy'});const e=r.errors.find(i=>i.code!=='UndetectableDelimiter');if(e)throw new Error(`CSV inválido: ${e.message}`);
 if(r.data.length>IMPORT_LIMITS.rows+1||r.data.some(row=>row.length>IMPORT_LIMITS.columns))throw new Error('Arquivo excede 10.000 linhas ou 100 colunas.');
 return r.data.map(row=>row.map(value=>({value,kind:value?'text':'blank'})));
}
export function parseWorkbook(bytes:ArrayBuffer|Uint8Array):ImportGrid {
 const wb=XLSX.read(bytes,{type:'array',cellText:true,cellDates:false,sheetRows:IMPORT_LIMITS.rows+2});if(wb.SheetNames.length>30)throw new Error('Máximo de 30 abas por arquivo.');
 return {sheets:wb.SheetNames.map(name=>{const ws=wb.Sheets[name];if(!ws)return {name,grid:[]};const ref=ws['!fullref']??ws['!ref'];if(!ref)return {name,grid:[]};const range=XLSX.utils.decode_range(ref);if(range.e.r>IMPORT_LIMITS.rows||range.e.c>=IMPORT_LIMITS.columns)throw new Error('Arquivo excede 10.000 linhas ou 100 colunas.');
 const grid:ImportCell[][]=[];for(let row=0;row<=range.e.r;row++){const line:ImportCell[]=[];for(let col=0;col<=range.e.c;col++){const c=ws[XLSX.utils.encode_cell({r:row,c:col})];line.push(!c?{kind:'blank',value:null}:{value:typeof c.v==='string'||typeof c.v==='number'?c.v:null,...(c.w?{formatted:c.w}:{}),kind:c.f?'formula':c.t==='e'?'error':c.t==='n'?'number':c.v==null?'blank':'text',date1904:!!wb.Workbook?.WBProps?.date1904});}grid.push(line);}return {name,grid};})};
}
export async function readImportFile(file:File):Promise<ImportGrid>{if(file.size>IMPORT_LIMITS.bytes)throw new Error('Arquivo maior que 10 MB.');if(/\.csv$/i.test(file.name))return {sheets:[{name:'CSV',grid:parseCsv(await file.text())}]};if(!/\.(xlsx|xls)$/i.test(file.name))throw new Error('Use XLSX, XLS ou CSV.');return parseWorkbook(await file.arrayBuffer());}
export function dateCell(cell:ImportCell|undefined,withTime=false):string {
 if(!cell||cell.kind==='blank'||cell.value==='')return '';
 if(cell.kind==='formula'||cell.kind==='error')throw new Error('Data com fórmula/erro.');
 if(typeof cell.value==='number'){
  const d=XLSX.SSF.parse_date_code(cell.value,{date1904:!!cell.date1904});if(!d||d.y<1900||d.y>9998)throw new Error('Data Excel inválida.');
  const day=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
  return dateText(withTime?`${day} ${String(d.H).padStart(2,'0')}:${String(d.M).padStart(2,'0')}:${String(Math.floor(d.S)).padStart(2,'0')}`:day,withTime);
 }
 return dateText(String(cell.value??''),withTime);
}
export type ImportOptions={carriers:{id:string;name:string;active:boolean}[];suppliers:{id:string;company_name:string;active:boolean;carrier_ids:string[]}[]};
export type PreviewRow={record:number;data:ImportRow|null;errors:string[];lineWarning:boolean;duplicate:boolean};
export function buildPreview(grid:ImportCell[][],headerRow:number,mapping:ImportMapping,options:ImportOptions,defaults:{carrier:string;supplier:string;purchase:string}):PreviewRow[] {
 const header=grid[headerRow-1];if(!header?.some(c=>c.value!=null&&String(c.value).trim()))throw new Error('Selecione uma linha de cabeçalho válida.');
 for(const i of Object.values(mapping))if(i===undefined||i<0||!Number.isInteger(i)||i>=header.length)throw new Error('Mapeamento de coluna inválido.');
 const seen=new Set<string>(),lines=new Set<string>();
 return grid.slice(headerRow).flatMap((cells,index)=>{
  if(cells.every(c=>c.value==null||String(c.value).trim()===''))return [];
  const record=headerRow+index+1,errors:string[]=[];let data:ImportRow|null=null;
  try{
   if(cells.length!==header.length)throw new Error(`Número de colunas diferente do cabeçalho (${cells.length}/${header.length}).`);
   const cell=(field:keyof ImportMapping)=>{const i=mapping[field];return i===undefined?undefined:cells[i];};
   const carrierName=textCell(cell('carrier')),supplierName=textCell(cell('supplier'));
   const carrier=carrierName?options.carriers.find(c=>c.active&&normalizeName(c.name)===normalizeName(carrierName)):options.carriers.find(c=>c.id===defaults.carrier&&c.active);
   const supplier=supplierName?options.suppliers.find(s=>s.active&&normalizeName(s.company_name)===normalizeName(supplierName)):options.suppliers.find(s=>s.id===defaults.supplier&&s.active);
   if(!supplier||!carrier||!supplier.carrier_ids.includes(carrier.id))throw new Error('Fornecedor/operadora não encontrado ou combinação sem vínculo válido.');
   const activation=dateCell(cell('activation_date')),last=dateCell(cell('last_connection_at'),true);
   // Data da compra opcional: sem coluna, sem valor ou sem padrão, a linha entra
   // com a compra desconhecida em vez de ser recusada.
   const purchase=dateCell(cell('purchase_date'))||defaults.purchase;
   const r=importRowSchema.safeParse({record,iccid:identifierCell(cell('iccid')),msisdn:identifierCell(cell('msisdn')),imei:identifierCell(cell('imei')),supplier_id:supplier.id,carrier_id:carrier.id,...(purchase?{purchase_date:purchase}:{}),...(activation?{activation_date:activation}:{}),...(last?{last_connection_at:last}:{}),... (textCell(cell('customer'))?{customer:textCell(cell('customer'))}:{}),notes:textCell(cell('notes'))});if(!r.success)errors.push(...r.error.issues.map(e=>e.message));else data=r.data;
  }catch(e){errors.push(e instanceof Error?e.message:'Linha inválida.');}
  const duplicate=!!data&&seen.has(data.iccid),lineWarning=!!data?.msisdn&&lines.has(data.msisdn);if(data){seen.add(data.iccid);if(data.msisdn)lines.add(data.msisdn);}
  return [{record,data,errors,lineWarning,duplicate}];
 });
}
