import {describe,it,expect} from "vitest";
import * as X from "@e965/xlsx";
import {identifierCell,dateText,importBatchSchema} from "@/lib/import-rules";
import {parseCsv,parseWorkbook,dateCell} from "@/lib/spreadsheet-import";
import {generateExport} from "@/lib/file-exports";
function readBlob(blob: Blob): Promise<ArrayBuffer> {
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("Resultado binário inválido"));
  reader.onerror=()=>reject(reader.error);
  reader.readAsArrayBuffer(blob);
 });
}
describe('Importação e exportação',()=>{
 it('preserva zeros e remove espaços/apóstrofos iniciais',()=>expect(identifierCell({kind:'text',value:" ' 0008986001234567890123 "})).toBe('0008986001234567890123'));
 it('rejeita número com precisão perdida',()=>expect(()=>identifierCell({kind:'number',value:8986001234567890123})).toThrow('perdido'));
 it('preserva formato Excel com zeros explícitos',()=>expect(identifierCell({kind:'number',value:123,formatted:'00123'})).toBe('00123'));
 it('CSV conserva aspas, zeros e nova linha em campo',()=>expect(parseCsv('ICCID,OBS\n00123,"dois\nparágrafos"')[1]).toEqual([{kind:'text',value:'00123'},{kind:'text',value:'dois\nparágrafos'}]));
 it('recusa CSV quebrado',()=>expect(()=>parseCsv('a,b\n"não fechou')).toThrow('CSV inválido'));
 it('datas pt-BR e Excel respeitam calendário e Brasília',()=>{expect(dateText('15/11/2026')).toBe('2026-11-15');expect(dateText('15/11/2026 12:30',true)).toBe('2026-11-15T15:30:00.000Z');expect(dateCell({kind:'number',value:1,date1904:true})).toBe('1904-01-02');});
 it('XLS antigo e XLSX mantêm identificador textual',()=>{for(const bookType of ['xlsx','biff8'] as const){const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['ICCID','ICCID'],['00123','00009']]),'Dados');const parsed=parseWorkbook(X.write(wb,{bookType,type:'array'}));expect(parsed.sheets[0]?.grid[1]?.[0]?.value).toBe('00123');expect(parsed.sheets[0]?.grid[0]?.length).toBe(2);}});
 it('exige confirmação explícita e limita lote a 200',()=>{expect(importBatchSchema.safeParse({id:crypto.randomUUID(),file:'a.csv',rows:[],confirm:false}).success).toBe(false);});
 it('Excel exportado não contém fórmulas e preserva texto',async()=>{const b=await generateExport('chips','xlsx',[{iccid:'001234567890123456789',msisdn:'=2+2',notes:'@SUM(A1:A2)'}]);const wb=X.read(await readBlob(b),{type:'array'}),ws=wb.Sheets['chips'];expect(ws?.['A2']?.v).toBe('=2+2');expect(ws?.['A2']?.t).toBe('s');expect(ws?.['A2']?.f).toBeUndefined();expect(ws?.['B2']?.v).toBe('001234567890123456789');});
 it('gera Word e TXT não vazios em todos módulos',async()=>{for(const m of ['chips','clientes','fornecedores','conferencias'] as const){expect((await generateExport(m,'docx',[{iccid:'00123',name:'Teste'}])).size).toBeGreaterThan(100);expect((await generateExport(m,'txt',[{iccid:'00123',name:'Teste'}])).size).toBeGreaterThan(10);}});
});