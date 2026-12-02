import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "@tanstack/react-router";
import {CheckCircle2,AlertTriangle} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {getImportReport,getImportHistory} from "@/lib/api/chip-import-preview.client";
import {chipFilterSchema} from "@/lib/chip-rules";

export function formatImportDate(value:string|null){
 if(!value)return "—";
 return new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(value));
}
const statuses:Record<string,string>={rascunho:"Rascunho",validando:"Validando",pronto:"Pronto",processando:"Processando",concluido:"Concluído",concluido_com_erros:"Concluído com ocorrências",falhou:"Falhou",cancelado:"Cancelado"};
export function ChipImportReport({id,onNew}:{id:string;onNew:()=>void}){
 const [page,setPage]=useState(0),[filter,setFilter]=useState<"todos"|"erro"|"duplicado">("todos");
 const q=useQuery({queryKey:["chip-import-report",id],queryFn:()=>getImportReport(id),retry:false});
 if(q.isPending)return <p role="status">Carregando relatório da importação…</p>;
 if(q.isError)return <Alert variant="destructive"><AlertDescription>{q.error.message}<Button type="button" variant="outline" className="ml-2" onClick={()=>void q.refetch()}>Tentar novamente</Button></AlertDescription></Alert>;
 const {entry,details}=q.data,rows=details.filter(r=>filter==="todos"||r.status===filter);
 const clean=entry.status==="concluido";
 return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="import-report-title">
  <div className="flex items-start gap-3">{clean?<CheckCircle2 aria-hidden="true" className="h-7 w-7 text-emerald-600"/>:<AlertTriangle aria-hidden="true" className="h-7 w-7 text-amber-600"/>}<div><h3 id="import-report-title" className="text-lg font-semibold">Relatório final da importação</h3><p className="text-sm text-muted-foreground">{statuses[entry.status]}</p></div></div>
  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{([["Total",entry.total_rows,""],["Importados",entry.success_rows,"text-emerald-700 dark:text-emerald-300"],["Duplicados",entry.duplicate_rows,"text-amber-700 dark:text-amber-300"],["Erros",entry.error_rows,"text-red-700 dark:text-red-300"]] as const).map(([label,value,color])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={"text-2xl font-bold "+color}>{value.toLocaleString("pt-BR")}</p></div>)}</div>
  <div className="space-y-2 rounded-lg border p-3"><h4 className="font-semibold">Dados da importação</h4><dl className="grid gap-3 text-sm sm:grid-cols-2">{([["Arquivo",entry.file_name],["Usuário",entry.actor_name],["Criada em",formatImportDate(entry.created_at)],["Finalizada em",formatImportDate(entry.finished_at)],["Total processado",entry.processed_rows+" / "+entry.total_rows],["ID da importação",entry.id]] as const).map(([label,value])=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-all font-medium">{value}</dd></div>)}</dl></div>
  <div className="space-y-2"><h4 className="font-semibold">Erros e duplicidades</h4><div className="flex flex-wrap gap-2">{(["todos","erro","duplicado"] as const).map(f=><Button key={f} type="button" variant={filter===f?"default":"outline"} size="sm" aria-pressed={filter===f} onClick={()=>{setFilter(f);setPage(0);}}>{f==="todos"?"Todos":f==="erro"?"Erros":"Duplicados"}</Button>)}</div>
   {rows.length===0?<p className="text-sm text-muted-foreground">Nenhuma ocorrência neste filtro.</p>:<><div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Linha","Lote","ICCID / MSISDN","Status","Detalhes"].map(h=><th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead><tbody>{rows.slice(page*50,page*50+50).map(r=><tr key={r.record_number} className="border-t align-top"><td className="p-3">{r.row_number}</td><td className="p-3">{r.batch_number}</td><td className="break-all p-3 font-mono text-xs">{r.raw_data?.iccid??"—"}<div>{r.raw_data?.msisdn??"—"}</div></td><td className={"p-3 "+(r.status==="erro"?"text-red-700 dark:text-red-300":"text-amber-700 dark:text-amber-300")}>{r.status==="erro"?"Erro":"Duplicado"}</td><td className="min-w-48 p-3">{[...new Set([r.processing_error,...r.validation_errors,...r.validation_warnings].filter(Boolean))].map((m,i)=><p key={i} className="break-words text-xs">{m}</p>)}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between gap-2"><Button type="button" size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">Página {page+1}/{Math.ceil(rows.length/50)}</span><Button type="button" size="sm" variant="outline" disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></>}
  </div>
  <div className="flex flex-wrap gap-3"><Button type="button" variant="outline" onClick={onNew}>Nova Importação</Button><Button asChild><Link to="/chips" search={{...chipFilterSchema.parse({}),importId:id}}>Ver Chips Importados</Link></Button></div>
 </section>;
}
export function ChipImportHistory({onReport,onResume,disabled=false}:{onReport:(id:string)=>void;onResume:(id:string,fileName:string)=>void;disabled?:boolean}){
 const [page,setPage]=useState(0);
 const q=useQuery({queryKey:["chip-import-history",page],queryFn:()=>getImportHistory(page),retry:false});
 return <section className="space-y-3 border-t pt-5"><div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Histórico de importações</h2><Button type="button" size="sm" variant="outline" disabled={q.isFetching||disabled} onClick={()=>void q.refetch()}>Atualizar</Button></div>
  {q.isPending&&<p role="status">Carregando histórico…</p>}
  {q.isError&&<Alert variant="destructive"><AlertDescription>{q.error.message}</AlertDescription></Alert>}
  {q.data&&<><div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Data","Usuário","Arquivo","Total","Situação","Ações"].map(h=><th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead><tbody>{q.data.entries.map(e=><tr key={e.id} className="border-t"><td className="whitespace-nowrap p-3">{formatImportDate(e.created_at)}</td><td className="break-all p-3">{e.actor_name}</td><td className="break-all p-3">{e.file_name}</td><td className="p-3">{e.total_rows}</td><td className="p-3">{statuses[e.status]??e.status}</td><td className="p-3">{["concluido","concluido_com_erros"].includes(e.status)?<Button type="button" size="sm" variant="outline" disabled={disabled} onClick={()=>onReport(e.id)}>Ver relatório</Button>:e.status==="processando"?<Button type="button" size="sm" variant="outline" disabled={disabled} onClick={()=>onResume(e.id,e.file_name)}>Retomar</Button>:"—"}</td></tr>)}</tbody></table></div>
   {!q.data.entries.length&&<p className="text-sm text-muted-foreground">Nenhuma importação encontrada.</p>}
   <div className="flex items-center justify-between gap-2"><Button type="button" size="sm" variant="outline" disabled={!page||disabled} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">Página {page+1}/{Math.max(1,Math.ceil(q.data.total/25))}</span><Button type="button" size="sm" variant="outline" disabled={disabled||(page+1)*25>=q.data.total} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></>}
 </section>;
}
