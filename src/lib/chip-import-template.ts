import { IMPORT_FIELDS, type ImportMapping, type ImportCell } from "./import-rules";
import { normalizeName } from "./supplier-rules";
export const CHIP_TEMPLATE_COLUMNS = ["Linha (MSISDN)", "ICCID", "IMEI", "Fornecedor", "Operadora", "Data da compra", "Limite de ativação", "Data de ativação", "Situação", "Cliente", "Observações"] as const;
// "Situação" saiu daqui: o importador já aceita a coluna e é por ela que os
// cancelados da base histórica entram. "Limite de ativação" continua pendente.
export const PENDING_IMPORT_COLUMNS = ["Limite de ativação"] as const;
export function templateMapping(header: ImportCell[]): ImportMapping {
 const aliases: Record<string,string> = {"linha (msisdn)":"msisdn","imei":"imei","operadora":"carrier"};
 const mapping: ImportMapping = {};
 for (const [i,c] of header.entries()) {
  const name=normalizeName(String(c.value??""));
  const field=IMPORT_FIELDS.find(([,label])=>normalizeName(label)===name)?.[0] ?? aliases[name];
  if (field && IMPORT_FIELDS.some(([k])=>k===field)) mapping[field as keyof ImportMapping]=i;
 }
 return mapping;
}
export function unsupportedTemplateValues(grid: ImportCell[][], headerRow: number): boolean {
 const indices=(grid[headerRow-1]??[]).flatMap((c,i)=>PENDING_IMPORT_COLUMNS.some(n=>normalizeName(n)===normalizeName(String(c.value??"")))?[i]:[]);
 return grid.slice(headerRow).some(row=>indices.some(i=>String(row[i]?.value??"").trim()!==""));
}
export async function generateChipTemplate(): Promise<Blob> {
 const X=await import("@e965/xlsx");
 const ws=X.utils.aoa_to_sheet([[...CHIP_TEMPLATE_COLUMNS],CHIP_TEMPLATE_COLUMNS.map(()=>"")]);
 ws["!cols"]=CHIP_TEMPLATE_COLUMNS.map(()=>({wch:25}));
 for(const [address,cell] of Object.entries(ws)){if(!address.startsWith("!")&&cell&&typeof cell==="object"){cell.t="s";cell.z="@";}}
 const wb=X.utils.book_new();X.utils.book_append_sheet(wb,ws,"Chips M2M");
 return new Blob([new Uint8Array(X.write(wb,{type:"array",bookType:"xlsx"}))],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
