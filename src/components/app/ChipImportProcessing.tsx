import {useEffect,useRef,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {ChipImportReport} from "@/components/app/ChipImportReport";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {getImportProgress,getImportIssues,processImportBatch,finishImport,type ImportProgress,type ProcessingIssue} from "@/lib/api/chip-import-preview.client";

const terminal=(p:ImportProgress)=>p.status==="concluido"||p.status==="concluido_com_erros";
export function ChipImportProcessing({id,fileName,onNew}:{id:string;fileName:string;onNew:()=>void}){
 const qc=useQueryClient();
 const lock=useRef(false),mounted=useRef(false);
 const [progress,setProgress]=useState<ImportProgress|null>(null),[issues,setIssues]=useState<ProcessingIssue[]>([]);
 const [running,setRunning]=useState(false),[error,setError]=useState(""),[report,setReport]=useState(false),[page,setPage]=useState(0);
 async function run(){
  if(lock.current)return;
  lock.current=true;setRunning(true);setError("");
  try{
   let p=await getImportProgress(id);
   if(!mounted.current)return;
   setProgress(p);
   setIssues(await getImportIssues(id,p.completed_batches));
   if(!terminal(p)&&p.status!=="processando")throw new Error("Importação não confirmada ou indisponível: "+p.status);
   while(!terminal(p)&&p.completed_batches<p.total_batches){
    if(!mounted.current)return;
    const batch=p.completed_batches+1;
    await processImportBatch(id,batch);
    const next=await getImportProgress(id);
    if(next.completed_batches<batch)throw new Error("O servidor ainda não confirmou a conclusão do lote "+batch+".");
    if(!mounted.current)return;
    p=next;setProgress(p);
    setIssues(await getImportIssues(id,p.completed_batches));
   }
   if(!mounted.current)return;
   if(!terminal(p)){
    await finishImport(id);
    p=await getImportProgress(id);
   }
   if(!terminal(p)||p.processed_rows!==p.total_rows||p.completed_batches!==p.total_batches||p.percent!==100)throw new Error("O servidor não confirmou a finalização completa.");
   const finalIssues=await getImportIssues(id,p.completed_batches);
   if(finalIssues.filter(i=>i.status==="erro").length!==p.error_rows||finalIssues.filter(i=>i.status==="duplicado").length!==p.duplicate_rows)throw new Error("Relatório incompleto. Consulte novamente.");
   if(!mounted.current)return;
   setProgress(p);setIssues(finalIssues);setPage(0);setReport(true);
   for(const key of ["chips","conferences","chip-options","auditoria","customers","customer-details","chip-history","assignment-search","chip-import-history","chip-import-report"])void qc.invalidateQueries({queryKey:[key]});
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Falha no processamento. Tente retomar.");}
  finally{lock.current=false;if(mounted.current)setRunning(false);}
 }
 useEffect(()=>{
  mounted.current=true;
  void run();
  return ()=>{mounted.current=false;};
  // The component is keyed by the confirmed import ID. StrictMode replay shares the lock.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[id]);
 const percent=progress?.percent??0,done=progress?.completed_batches??0,total=progress?.total_batches??0;
 const pageSize=50;
 if(report)return <ChipImportReport key={id} id={id} onNew={onNew}/>;
 return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="processing-title">
  <h3 id="processing-title" className="text-lg font-semibold">{report?"Etapa 6 — Relatório da importação":"Etapa 5 — Processamento da importação"}</h3>
  <p className="break-all text-sm font-medium">{fileName}</p><p className="break-all text-xs text-muted-foreground">Importação: {id}</p>
  <div className="space-y-2" aria-live="polite"><div className="flex justify-between gap-2 text-sm"><span>{progress?.processed_rows??0} / {progress?.total_rows??"…"} registros processados</span><strong>{percent.toLocaleString("pt-BR")}%</strong></div>
   <div className="h-3 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progresso da importação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="h-full rounded-full bg-primary transition-all duration-300" style={{width:percent+"%"}}/></div>
   <p className="text-xs text-muted-foreground">{report?(progress?.status==="concluido"?"Concluída com sucesso":"Concluída com erros ou duplicidades"):running?(done===total&&total>0?"Finalizando…":total>0?"Lote "+(done+1)+"/"+total:"Consultando progresso…"):error?"Processamento interrompido; retome a mesma importação.":"Consultando…"}</p>
  </div>
  {progress&&<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{([["Total",progress.total_rows],["Importados",progress.success_rows],["Duplicados",progress.duplicate_rows],["Erros",progress.error_rows]] as const).map(([label,value])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-bold">{value.toLocaleString("pt-BR")}</p></div>)}</div>}
  {!report&&total>0&&<div className="max-h-48 overflow-auto rounded-lg border p-3"><h4 className="mb-2 text-sm font-semibold">Lotes</h4><div className="grid gap-2 sm:grid-cols-2">{Array.from({length:total},(_,i)=><div key={i} className="flex justify-between gap-2 text-sm"><span>Lote {i+1}/{total}</span><span className={i<done?"text-emerald-700 dark:text-emerald-300":"text-muted-foreground"}>{i<done?"Concluído":i===done?(running?"Em processamento":"Aguardando retomada"):"Pendente"}</span></div>)}</div></div>}
  <div className="space-y-2"><h4 className="font-semibold">Erros e duplicidades ({issues.length})</h4>{!issues.length?<p className="text-sm text-muted-foreground">Nenhum erro ou duplicidade nos lotes consultados.</p>:<><div className="max-h-80 overflow-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr><th scope="col" className="p-2">Linha</th><th scope="col" className="p-2">Lote</th><th scope="col" className="p-2">Ocorrência</th></tr></thead><tbody>{issues.slice(page*pageSize,(page+1)*pageSize).map(issue=><tr key={issue.record_number} className="border-t"><td className="p-2">{issue.row_number}</td><td className="p-2">{issue.batch_number}</td><td className={"break-words p-2 "+(issue.status==="erro"?"text-red-700 dark:text-red-300":"text-amber-700 dark:text-amber-300")}>{issue.status==="erro"?"Erro":"Duplicado"}: {issue.processing_error??"Sem detalhe"}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between gap-2"><Button type="button" size="sm" variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">Página {page+1}/{Math.ceil(issues.length/pageSize)}</span><Button type="button" size="sm" variant="outline" disabled={(page+1)*pageSize>=issues.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></>}</div>
  {error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
  {!report&&<p className="text-xs text-muted-foreground">Importação confirmada: cancelamento indisponível. Mantenha esta página aberta durante o processamento. A retomada usa os lotes já confirmados pelo servidor.</p>}
  {!report&&error&&<Button type="button" disabled={running} onClick={()=>void run()}>Retomar processamento</Button>}
  {report&&<Button type="button" onClick={onNew}>Nova importação</Button>}
 </section>;
}
