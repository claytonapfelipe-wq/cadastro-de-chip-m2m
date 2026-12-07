import {z} from "zod";
import {isValid,parse,format,parseISO} from "date-fns";
import {fromZonedTime} from "date-fns-tz";
import {normalizeIccid,todayBR} from "./chip-rules";
export const IMPORT_LIMITS={bytes:10*1024*1024,rows:10000,columns:100,batch:200};
export type ImportCell={value:string|number|null;formatted?:string;kind:'text'|'number'|'blank'|'formula'|'error';date1904?:boolean};
export type ImportGrid={sheets:{name:string;grid:ImportCell[][]}[]};
export const IMPORT_FIELDS=[['carrier','Operadora / MVNO'],['supplier','Fornecedor'],['msisdn','Linha / Simcard'],['iccid','ICCID'],['purchase_date','Data da compra'],['activation_date','Data de ativação'],['last_connection_at','Última conexão'],['imei','IMEI remoto'],['customer','Cliente'],['notes','Observações']] as const;
export type ImportField=(typeof IMPORT_FIELDS)[number][0];
export type ImportMapping=Partial<Record<ImportField,number>>;
// Data da compra é opcional: há chips antigos cuja data ninguém sabe
// (decisão do dono, 07/12/2026). Ausente = desconhecida, preenchida depois.
export const importRowSchema=z.object({record:z.number().int().min(1).max(1000000),iccid:z.string().transform(normalizeIccid).pipe(z.string().regex(/^\d{1,32}$/,'ICCID obrigatório: até 32 dígitos em texto.')),msisdn:z.string().transform(normalizeIccid).pipe(z.string().max(32)).default(''),imei:z.string().trim().max(32).default(''),carrier_id:z.string().uuid('Operadora obrigatória.'),supplier_id:z.string().uuid('Fornecedor obrigatório.'),purchase_date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>isValid(parseISO(v))&&format(parseISO(v),'yyyy-MM-dd')===v&&v<=todayBR(),'Compra inválida ou futura.').optional(),activation_date:z.string().optional(),last_connection_at:z.string().datetime({offset:true}).optional(),customer:z.string().trim().max(160).optional(),notes:z.string().trim().max(2000).default('')}).strict().superRefine((r,ctx)=>{if(r.activation_date&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.activation_date)||!isValid(parseISO(r.activation_date))||(r.purchase_date&&r.activation_date<r.purchase_date)||r.activation_date>todayBR()))ctx.addIssue({code:'custom',message:'Ativação deve estar entre compra e hoje.'});if(r.last_connection_at&&new Date(r.last_connection_at)>new Date())ctx.addIssue({code:'custom',message:'Última conexão futura.'});});
export type ImportRow=z.infer<typeof importRowSchema>;
export const importBatchSchema=z.object({id:z.string().uuid(),file:z.string().min(1).max(200),rows:z.array(importRowSchema).min(1).max(IMPORT_LIMITS.batch),confirm:z.literal(true),allowDuplicateLines:z.boolean().default(false)}).strict();
export function identifierCell(cell:ImportCell|undefined):string {
 if(!cell||cell.kind==='blank')return '';
 if(cell.kind==='formula'||cell.kind==='error')throw new Error('Identificador com fórmula/erro: converta a célula para texto.');
 if(typeof cell.value==='number'){
  if(!Number.isSafeInteger(cell.value)||Math.abs(cell.value)>=1e15||cell.value<0)throw new Error('Célula numérica pode ter perdido dígitos; forneça o identificador original como texto.');
  const displayed=normalizeIccid(cell.formatted??'');
  if(displayed&&/^[+\d]+$/.test(displayed))return displayed;
  return String(cell.value);
 }
 return normalizeIccid(String(cell.value??''));
}
export function textCell(cell:ImportCell|undefined):string {if(!cell||cell.kind==='blank')return '';if(cell.kind==='formula'||cell.kind==='error')throw new Error('Célula com fórmula/erro não é aceita.');return String(cell.formatted??cell.value??'').trim();}
export function dateText(value:string,withTime=false):string {
 if(!value.trim())return '';
 const v=value.trim();
 if(withTime&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)){const d=new Date(v);if(!isValid(d))throw new Error('Data/hora inválida.');return d.toISOString();}
 const formats=withTime?['dd/MM/yyyy HH:mm:ss','dd/MM/yyyy HH:mm','yyyy-MM-dd HH:mm:ss','yyyy-MM-dd HH:mm','yyyy-MM-dd\'T\'HH:mm:ss','dd/MM/yyyy','yyyy-MM-dd']:['dd/MM/yyyy','yyyy-MM-dd','d/M/yyyy'];
 for(const pattern of formats){const d=parse(v,pattern,new Date(2000,0,1));if(isValid(d)&&format(d,pattern)===v)return withTime?fromZonedTime(format(d,'yyyy-MM-dd HH:mm:ss'),'America/Sao_Paulo').toISOString():format(d,'yyyy-MM-dd');}
 throw new Error('Data inválida; use dd/MM/aaaa ou aaaa-mm-dd.');
}
