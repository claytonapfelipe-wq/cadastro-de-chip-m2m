import {useRef,useState} from "react";
import {useServerFn} from "@tanstack/react-start";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {chipOptionsFn} from "@/lib/api/chips.functions";
import {CHIP_MAPPING_FIELDS,type ChipColumnMapping} from "@/lib/chip-import-mapping";
import {prepareChipRows,previewStatus,summarizePreview,type PreparedImportRow,type ValidatedImportRow,type PreviewStatus} from "@/lib/chip-import-preview";
import {cancelPreviewImport,validatePreviewImport,confirmPreviewImport,previewImportState} from "@/lib/api/chip-import-preview.client";
import {ChipImportProcessing} from "@/components/app/ChipImportProcessing";
import {ChipImportConfirm} from "@/components/app/ChipImportConfirm";
import type {ImportCell} from "@/lib/import-rules";
const statusLabel={valido:"Válido",invalido:"Inválido",duplicado:"Duplicado"};
const statusStyle={valido:"bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",invalido:"bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",duplicado:"bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"};
const PAGE_SIZE=50;
export function ChipImportPreview({file,grid,headerRow,mapping,onBack,onBusy,onNew}:{file:File;grid:ImportCell[][];headerRow:number;mapping:ChipColumnMapping;onBack:()=>void;onBusy:(busy:boolean)=>void;onNew:()=>void}){
 const optionsFn=useServerFn(chipOptionsFn),lock=useRef(false),idRef=useRef<string|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[id,setId]=useState<string|null>(null);
 const [prepared,setPrepared]=useState<PreparedImportRow[]>([]),[rows,setRows]=useState<ValidatedImportRow[]>([]),[page,setPage]=useState(0),[filter,setFilter]=useState<PreviewStatus|"todos">("todos"),[review,setReview]=useState(false);
 const [confirmed,setConfirmed]=useState(false),[confirmError,setConfirmError]=useState(""),[uncertain,setUncertain]=useState(false);
 const summary=summarizePreview(rows,prepared);
 const visible=rows.filter(r=>filter==="todos"||previewStatus(r,prepared[r.record_number-1]?.localErrors)===filter);
 const fields=CHIP_MAPPING_FIELDS.filter(([key])=>mapping[key]!==undefined);
 function start(){lock.current=true;setBusy(true);onBusy(true);setError("");}
 function stop(keepLocked=false){lock.current=false;setBusy(false);onBusy(keepLocked);setMessage("");}
 async function discard(){
  if(idRef.current){await cancelPreviewImport(idRef.current);idRef.current=null;setId(null);}
 }
 async function validate(){
  if(lock.current||confirmed||uncertain)return;
  start();setRows([]);setReview(false);setPage(0);setFilter("todos");
  try{
   await discard();
   setMessage("Preparando dados e catálogo…");
   const p=prepareChipRows(grid,headerRow,mapping,await optionsFn());
   setPrepared(p);
   const result=await validatePreviewImport(file,mapping,p,v=>{idRef.current=v;setId(v);},setMessage);
   setRows(result);
  }catch(e){setError(e instanceof Error?e.message:"Falha ao validar importação.");}
  finally{stop();}
 }
 async function back(){
  if(lock.current||confirmed||uncertain)return;
  start();
  try{await discard();onBack();}catch(e){setError(e instanceof Error?e.message:"Não foi possível cancelar a prévia.");}finally{stop();}
 }
 async function confirm(){
  if(lock.current||confirmed||!idRef.current||summary.valido===0)return;
  const target=idRef.current;
  start();setConfirmError("");
  let keepLocked=false;
  try{
   await confirmPreviewImport(target);
   setConfirmed(true);setReview(false);setUncertain(false);keepLocked=true;
  }catch(e){
   const detail=e instanceof Error?e.message:"Não foi possível confirmar.";
   try{
    const state=await previewImportState(target);
    if(state==="processando"){setConfirmed(true);setReview(false);setUncertain(false);keepLocked=true;}
    else if(state==="pronto"){setUncertain(false);setConfirmError(detail);}
    else{setUncertain(true);keepLocked=true;setConfirmError("Estado inesperado da importação: "+state+". Consulte novamente antes de continuar.");}
   }catch{setUncertain(true);keepLocked=true;setConfirmError(detail+" Não foi possível verificar o estado. Tente confirmar novamente; a operação é idempotente.");}
  }finally{stop(keepLocked);}
 }
 if(confirmed&&id)return <ChipImportProcessing key={id} id={id} fileName={file.name} onNew={()=>{idRef.current=null;setId(null);setConfirmed(false);setRows([]);setPrepared([]);onBusy(false);onNew();}}/>;
 return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="preview-title">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="preview-title" className="font-semibold">Etapa 3 — Prévia e validação</h3><Button type="button" variant="outline" disabled={busy||confirmed||uncertain} onClick={back}>Voltar ao mapeamento</Button>{id&&!confirmed&&!uncertain&&<Button type="button" variant="outline" disabled={busy} onClick={back}>Cancelar importação</Button>}</div>
  <p className="text-sm text-muted-foreground">Valide os dados no sistema antes de confirmar. Até 8.000 registros por importação, em lotes de 200.</p>
  {!rows.length&&<Button type="button" disabled={busy} onClick={validate}>{id?"Reiniciar validação":"Validar registros no sistema"}</Button>}
  {busy&&<p role="status" className="text-sm text-primary">{message||"Processando…"}</p>}
  {error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
  {rows.length>0&&<>
   <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{([["Total",summary.total,""],["Válidos",summary.valido,"text-emerald-700 dark:text-emerald-300"],["Inválidos",summary.invalido,"text-red-700 dark:text-red-300"],["Duplicados",summary.duplicado,"text-amber-700 dark:text-amber-300"]] as const).map(([label,value,style])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={"text-2xl font-bold "+style}>{value.toLocaleString("pt-BR")}</p></div>)}</div>
   <p className="text-xs text-muted-foreground">Duplicados são avisos de ICCID na prévia, sujeitos à revalidação no processamento. Inválidos têm prioridade na classificação; MSISDN repetido sem autorização é inválido.</p>
   <div className="flex flex-wrap gap-2">{(["todos","valido","invalido","duplicado"] as const).map(f=><Button type="button" key={f} size="sm" variant={filter===f?"default":"outline"} aria-pressed={filter===f} onClick={()=>{setFilter(f);setPage(0);}}>{f==="todos"?"Todos":statusLabel[f]}</Button>)}</div>
   <div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr><th scope="col" className="p-3">Linha</th><th scope="col" className="p-3">Status</th>{fields.map(([key,label])=><th key={key} scope="col" className="whitespace-nowrap p-3">{label}</th>)}<th scope="col" className="min-w-64 p-3">Erros e avisos</th></tr></thead><tbody>
    {visible.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(r=>{
     const source=prepared[r.record_number-1],status=previewStatus(r,source?.localErrors);
     const errors=[...new Set([...(source?.localErrors??[]),...r.validation_errors])];
     return <tr key={r.record_number} className="border-t align-top"><td className="p-3">{r.row_number}</td><td className="p-3"><span className={"rounded-full px-2 py-1 text-xs font-medium "+statusStyle[status]}>{statusLabel[status]}</span></td>
      {fields.map(([key])=><td key={key} className="max-w-64 break-all p-3">{source?.original[key]||"—"}</td>)}
      <td className="p-3">{errors.map(e=><p key={e} className="text-xs text-red-700 dark:text-red-300">Erro: {e}</p>)}{r.validation_warnings.map((w,i)=><p key={i} className="text-xs text-amber-700 dark:text-amber-300">Aviso: {w}</p>)}{!errors.length&&!r.validation_warnings.length&&"—"}</td>
     </tr>;
    })}
   </tbody></table></div>
   {!visible.length&&<p className="text-sm text-muted-foreground">Nenhum registro com este status.</p>}
   <div className="flex flex-wrap items-center justify-between gap-2"><Button type="button" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><p className="text-sm">Página {page+1} de {Math.max(1,Math.ceil(visible.length/PAGE_SIZE))} · {visible.length} registros</p><Button type="button" variant="outline" disabled={(page+1)*PAGE_SIZE>=visible.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>
   <div className="flex justify-end"><Button type="button" disabled={busy||confirmed||summary.valido===0||!id} onClick={()=>{setConfirmError("");setReview(true);}}>Confirmar Importação</Button></div>
   <ChipImportConfirm open={review} onClose={()=>{if(!uncertain){setReview(false);setConfirmError("");}}} onStart={confirm} summary={summary} fileName={file.name} busy={busy} error={confirmError} preventClose={uncertain}/>

  </>}
 </section>;
}
