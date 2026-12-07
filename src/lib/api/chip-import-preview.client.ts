import type {SupabaseClient} from "@supabase/supabase-js";
import {supabase} from "@/integrations/supabase/client";
import {z} from "zod";
import {IMPORT_BATCH_SIZE,type PreparedImportRow,type ValidatedImportRow} from "@/lib/chip-import-preview";
import type {ChipColumnMapping} from "@/lib/chip-import-mapping";

// The generated database types predate the new migrations; validate the RPC results at runtime.
const db=supabase as unknown as SupabaseClient;
const rowSchema=z.object({record_number:z.number().int(),row_number:z.number().int(),batch_number:z.number().int(),validation_status:z.enum(["valido","invalido","pendente"]),validation_errors:z.array(z.string()),validation_warnings:z.array(z.string()),normalized_data:z.record(z.string(),z.unknown()).nullable()});
const progressSchema=z.object({status:z.string(),total_rows:z.number(),staged_rows:z.number(),validated_rows:z.number()});
async function rpc(name:string,args:Record<string,unknown>){
 const {data,error}=await db.rpc(name,args);
 if(error)throw new Error("Falha em "+name+" ("+error.code+"): "+error.message);
 return data;
}
export async function cancelPreviewImport(id:string){await rpc("cancel_chip_import",{p_import_id:id});}
export async function validatePreviewImport(file:File,mapping:ChipColumnMapping,rows:PreparedImportRow[],onId:(id:string)=>void,onProgress:(message:string)=>void):Promise<ValidatedImportRow[]>{
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
 const id=z.string().uuid().parse(await rpc("create_chip_import",{p_file_name:file.name,p_file_format:/\.csv$/i.test(file.name)?"csv":"xlsx",p_file_hash:hash,p_total_rows:rows.length,p_column_mapping:mapping,p_allow_duplicate_lines:false}));
 onId(id);
 const batches=Math.ceil(rows.length/IMPORT_BATCH_SIZE);
 for(let i=0;i<batches;i++){
  onProgress("Enviando lote "+(i+1)+" de "+batches+"…");
  const part=rows.slice(i*IMPORT_BATCH_SIZE,(i+1)*IMPORT_BATCH_SIZE).map(r=>r.envelope);
  const result=z.object({saved:z.number(),errors:z.number()}).parse(await rpc("stage_chip_import_rows",{p_import_id:id,p_rows:part}));
  if(result.saved!==part.length||result.errors!==0)throw new Error("Não foi possível receber todas as linhas do lote "+(i+1)+".");
 }
 for(let b=1;b<=batches;b++){
  onProgress("Validando lote "+b+" de "+batches+"…");
  const result=z.object({valid:z.number(),invalid:z.number()}).parse(await rpc("validate_chip_import_batch",{p_import_id:id,p_batch_number:b}));
  if(result.valid+result.invalid!==Math.min(IMPORT_BATCH_SIZE,rows.length-(b-1)*IMPORT_BATCH_SIZE))throw new Error("Validação incompleta no lote "+b+".");
 }
 const progress=progressSchema.parse(await rpc("get_chip_import_progress",{p_import_id:id}));
 if(progress.status!=="pronto"||progress.total_rows!==rows.length||progress.staged_rows!==rows.length||progress.validated_rows!==rows.length)throw new Error("O servidor não confirmou a validação completa.");
 const result:ValidatedImportRow[]=[];
 for(let offset=0;offset<rows.length;offset+=IMPORT_BATCH_SIZE){
  onProgress("Carregando prévia "+Math.min(offset+IMPORT_BATCH_SIZE,rows.length)+" de "+rows.length+"…");
  const {data,error}=await db.from("chip_import_rows").select("record_number,row_number,batch_number,validation_status,validation_errors,validation_warnings,normalized_data").eq("import_id",id).order("record_number").range(offset,offset+IMPORT_BATCH_SIZE-1);
  if(error)throw new Error("Falha ao consultar prévia ("+error.code+").");
  result.push(...z.array(rowSchema).parse(data));
 }
 if(result.length!==rows.length||result.some((r,i)=>r.record_number!==i+1||r.row_number!==rows[i]?.envelope.row_number||r.validation_status==="pendente"))throw new Error("Prévia incompleta ou inconsistente.");
 return result;
}

export async function confirmPreviewImport(id:string){
 const result=z.object({id:z.string().uuid(),status:z.literal("processando"),confirmed_at:z.string(),started_at:z.string()}).parse(await rpc("confirm_chip_import",{p_import_id:id,p_confirm:true}));
 if(result.id!==id)throw new Error("Confirmação retornou uma importação diferente.");
 return result;
}
export async function previewImportState(id:string){
 return progressSchema.parse(await rpc("get_chip_import_progress",{p_import_id:id})).status;
}

const counter=z.number().int().nonnegative();
const processingSchema=progressSchema.extend({
 id:z.string().uuid(),processed_rows:counter,success_rows:counter,error_rows:counter,duplicate_rows:counter,
 completed_batches:counter,total_batches:counter,percent:z.number().min(0).max(100),finished_at:z.string().nullable()
});
export type ImportProgress=z.infer<typeof processingSchema>;
export async function getImportProgress(id:string):Promise<ImportProgress>{
 const p=processingSchema.parse(await rpc("get_chip_import_progress",{p_import_id:id}));
 if(p.id!==id||p.total_rows<1||p.total_rows>8000||p.total_batches!==Math.ceil(p.total_rows/IMPORT_BATCH_SIZE)||p.completed_batches>p.total_batches||p.processed_rows>p.total_rows||p.processed_rows!==p.success_rows+p.error_rows+p.duplicate_rows||p.processed_rows!==Math.min(p.completed_batches*IMPORT_BATCH_SIZE,p.total_rows))throw new Error("Contadores de processamento inconsistentes.");
 return p;
}
export const processingIssueSchema=z.object({record_number:counter,row_number:counter,batch_number:counter,status:z.enum(["erro","duplicado"]),processing_error:z.string().nullable()});
export type ProcessingIssue=z.infer<typeof processingIssueSchema>;
export async function getImportIssues(id:string,completedBatches:number):Promise<ProcessingIssue[]>{
 const result:ProcessingIssue[]=[];
 for(let offset=0;offset<8000;offset+=200){
  const {data,error}=await db.from("chip_import_rows").select("record_number,row_number,batch_number,status,processing_error").eq("import_id",id).lte("batch_number",completedBatches).in("status",["erro","duplicado"]).order("record_number").range(offset,offset+199);
  if(error)throw new Error("Falha ao consultar erros ("+error.code+").");
  const part=z.array(processingIssueSchema).parse(data);result.push(...part);
  if(part.length<200)break;
 }
 return result;
}
export async function processImportBatch(id:string,batch:number){
 const p=z.object({import_id:z.string().uuid(),batch_number:counter,saved:counter,duplicates:counter,errors:counter,results:z.array(z.object({record:counter,row_number:counter,status:z.enum(["importado","duplicado","erro"]),message:z.string().nullable()}))}).parse(await rpc("process_chip_import_batch",{p_import_id:id,p_batch_number:batch}));
 if(p.import_id!==id||p.batch_number!==batch||p.results.length!==p.saved+p.duplicates+p.errors)throw new Error("Resultado de lote inconsistente.");
 return p;
}
export async function finishImport(id:string){
 const p=z.object({id:z.string().uuid(),status:z.enum(["concluido","concluido_com_erros"])}).parse(await rpc("finish_chip_import",{p_import_id:id}));
 if(p.id!==id)throw new Error("Finalização retornou outra importação.");
}

const historySchema=z.object({
 id:z.string().uuid(),actor_id:z.string().uuid(),file_name:z.string(),created_at:z.string(),finished_at:z.string().nullable(),
 status:z.string(),total_rows:counter,processed_rows:counter,success_rows:counter,error_rows:counter,duplicate_rows:counter
});
export type ImportHistoryEntry=z.infer<typeof historySchema>&{actor_name:string};
async function actorNames(ids:string[]){
 const names=new Map<string,string>();
 if(!ids.length)return names;
 const r=await db.from("profiles").select("id,full_name,username").in("id",ids);
 // Profile visibility may be narrower than import visibility; never bypass RLS.
 if(!r.error)for(const p of r.data??[])names.set(p.id,p.full_name||p.username||p.id);
 return names;
}
const historyColumns="id,actor_id,file_name,created_at,finished_at,status,total_rows,processed_rows,success_rows,error_rows,duplicate_rows";
export async function getImportHistory(page:number){
 const {data,error,count}=await db.from("chip_imports").select(historyColumns,{count:"exact"}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*25,page*25+24);
 if(error)throw new Error("Não foi possível consultar o histórico ("+error.code+").");
 const entries=z.array(historySchema).parse(data),names=await actorNames([...new Set(entries.map(e=>e.actor_id))]);
 return {entries:entries.map(e=>({...e,actor_name:names.get(e.actor_id)??e.actor_id})),total:count??0};
}
export async function getImportReport(id:string){
 const p=await getImportProgress(id);
 if(!["concluido","concluido_com_erros"].includes(p.status)||p.processed_rows!==p.total_rows||p.completed_batches!==p.total_batches||p.percent!==100)throw new Error("A importação ainda não foi finalizada.");
 const h=await db.from("chip_imports").select(historyColumns).eq("id",id).single();
 if(h.error)throw new Error("Não foi possível consultar os dados da importação.");
 const entry=historySchema.parse(h.data),names=await actorNames([entry.actor_id]);
 if(entry.processed_rows!==p.processed_rows||entry.success_rows!==p.success_rows||entry.error_rows!==p.error_rows||entry.duplicate_rows!==p.duplicate_rows)throw new Error("Relatório inconsistente.");
 const detailSchema=processingIssueSchema.extend({validation_errors:z.array(z.string()),validation_warnings:z.array(z.string()),raw_data:z.object({iccid:z.union([z.string(),z.number(),z.null()]).optional(),msisdn:z.union([z.string(),z.number(),z.null()]).optional()}).nullable()});
 const details:z.infer<typeof detailSchema>[]=[];
 for(let offset=0;offset<8000;offset+=200){
  const r=await db.from("chip_import_rows").select("record_number,row_number,batch_number,status,processing_error,validation_errors,validation_warnings,raw_data").eq("import_id",id).in("status",["erro","duplicado"]).order("record_number").range(offset,offset+199);
  if(r.error)throw new Error("Não foi possível consultar os detalhes das ocorrências.");
  const part=z.array(detailSchema).parse(r.data);details.push(...part);
  if(part.length<200)break;
 }
 if(details.filter(e=>e.status==="erro").length!==p.error_rows||details.filter(e=>e.status==="duplicado").length!==p.duplicate_rows)throw new Error("Detalhes incompletos. Tente novamente.");
 return {entry:{...entry,actor_name:names.get(entry.actor_id)??entry.actor_id},details};
}
export async function getImportedChips(id:string,page:number){
 // Authorize through the import header first, not merely the broader chips read policy.
 const p=await getImportProgress(id);
 if(!["concluido","concluido_com_erros"].includes(p.status))throw new Error("Importação ainda não concluída.");
 const r=await db.from("chips").select("id,iccid,msisdn,imei,status,purchase_date,plan_name,import_row_number",{count:"exact"}).eq("import_id",id).eq("record_source","importacao").order("import_row_number").order("id").range(page*50,page*50+49);
 if(r.error)throw new Error("Não foi possível listar os chips desta importação.");
 const schema=z.object({id:z.string().uuid(),iccid:z.string(),msisdn:z.string().nullable(),imei:z.string().nullable(),status:z.string(),purchase_date:z.string(),plan_name:z.string().nullable(),import_row_number:counter});
 return {rows:z.array(schema).parse(r.data),total:r.count??0};
}
