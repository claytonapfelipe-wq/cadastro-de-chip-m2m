import {z} from "zod";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {Database} from "@/integrations/supabase/types";
import {importBatchSchema,importRowSchema} from "@/lib/import-rules";
import {chipFilterSchema} from "@/lib/chip-rules";
import {customerFilter} from "@/lib/customer-rules";
import {conferenceFilter} from "@/lib/conference-rules";
import {requireActiveUser} from "./suppliers.server";
import {operationError} from "./customers.server";
type DB=SupabaseClient<Database>;
export const exportSchema=z.object({module:z.enum(['chips','clientes','fornecedores','conferencias']),format:z.enum(['xlsx','docx','txt']),filter:z.record(z.string(),z.unknown())});
export async function importChips(c:DB,u:string,raw:z.input<typeof importBatchSchema>){await requireActiveUser(c,u);const d=importBatchSchema.parse(raw);const r=await c.rpc('import_chips',{p_id:d.id,p_file:d.file,p_rows:d.rows,p_confirm:d.confirm,p_allow_duplicate_lines:d.allowDuplicateLines});if(r.error)operationError(r.error);return z.object({results:z.array(z.object({record:z.number(),iccid:z.string().nullable(),status:z.enum(['salvo','duplicado','erro']),message:z.string().nullable()})),saved:z.number(),duplicates:z.number(),errors:z.number()}).parse(r.data);}
export async function previewImport(c:DB,u:string,raw:z.input<typeof importRowSchema>[]){await requireActiveUser(c,u);const d=z.array(importRowSchema).min(1).max(200).parse(raw);const r=await c.rpc('preview_import_rows',{p_rows:d});if(r.error)operationError(r.error);return z.array(z.object({record:z.number(),duplicate:z.boolean(),lineDuplicate:z.boolean(),customerError:z.string().nullable().optional(),customerName:z.string().nullable().optional()})).parse(r.data);}
export async function exportData(c:DB,u:string,raw:z.infer<typeof exportSchema>){await requireActiveUser(c,u);const d=exportSchema.parse(raw);let filter:Record<string,unknown>;if(d.module==='chips')filter=chipFilterSchema.parse(d.filter);else if(d.module==='clientes')filter=customerFilter.parse(d.filter);else if(d.module==='conferencias')filter=conferenceFilter.parse(d.filter);else filter=z.object({q:z.string().max(100).default(''),status:z.enum(['todos','ativos','inativos']).default('todos'),carrier:z.string().max(36).default(''),sort:z.enum(['nome','nome_desc','atualizado']).default('nome')}).parse(d.filter);const r=await c.rpc('export_data',{p_module:d.module,p_filter:filter as Database['public']['Functions']['export_data']['Args']['p_filter'],p_format:d.format});if(r.error)operationError(r.error);return z.object({rows:z.array(z.record(z.string(),z.union([z.string(),z.number(),z.boolean(),z.null()]))),count:z.number(),preparedAt:z.string()}).parse(r.data);}
