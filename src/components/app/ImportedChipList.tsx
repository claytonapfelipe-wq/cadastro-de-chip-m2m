import { plural } from "@/lib/utils";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "@tanstack/react-router";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {getImportedChips} from "@/lib/api/chip-import-preview";
import {CHIP_LABELS,chipFilterSchema,formatLocalDate} from "@/lib/chip-rules";
export function ImportedChipList({id}:{id:string}){
 const [page,setPage]=useState(0);
 const q=useQuery({queryKey:["chips","importacao",id,page],queryFn:()=>getImportedChips(id,page),retry:false});
 return <section className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">Chips importados</h1><Button asChild variant="outline"><Link to="/chips" search={chipFilterSchema.parse({})}>Todos os chips</Link></Button><Button asChild variant="outline"><Link to="/importacao">Histórico de importações</Link></Button></div>
  <p className="break-all text-xs text-muted-foreground">Importação: {id}</p>
  {q.isPending&&<p role="status">Carregando chips…</p>}
  {q.isError&&<Alert variant="destructive"><AlertDescription>{q.error.message}<Button variant="outline" className="ml-2" onClick={()=>void q.refetch()}>Tentar novamente</Button></AlertDescription></Alert>}
  {q.data&&<><p className="text-sm">{plural(q.data.total, "chip")} desta importação</p><div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Linha da planilha","ICCID","MSISDN","IMEI","Plano","Situação","Compra"].map(h=><th key={h} scope="col" className="whitespace-nowrap p-3">{h}</th>)}</tr></thead><tbody>{q.data.rows.map(r=><tr key={r.id} className="border-t"><td className="p-3">{r.import_row_number}</td><td className="p-3 font-mono text-xs">{r.iccid}</td><td className="p-3">{r.msisdn??"—"}</td><td className="p-3">{r.imei??"—"}</td><td className="p-3">{r.plan_name??"—"}</td><td className="p-3">{CHIP_LABELS[r.status as keyof typeof CHIP_LABELS]??r.status}</td><td className="p-3">{formatLocalDate(r.purchase_date)}</td></tr>)}</tbody></table></div>
  {!q.data.rows.length&&<p className="text-sm text-muted-foreground">Nenhum chip importado com sucesso nesta operação.</p>}
  <div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-sm">Página {page+1}/{Math.max(1,Math.ceil(q.data.total/50))}</span><Button variant="outline" disabled={(page+1)*50>=q.data.total} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></>}
 </section>;
}
