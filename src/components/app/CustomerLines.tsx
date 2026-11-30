import {useState} from "react";
import {useServerFn} from "@tanstack/react-start";
import {useQuery,useMutation} from "@tanstack/react-query";
import {assignmentSearchFn,customersFn,changeHolderFn,linkedLinesFn} from "@/lib/api/customers.functions";
import {HOLDER_REASONS,normalizeLineSearch,canChangeChipHolder,HOLDER_BLOCKED_MESSAGE,type Customer} from "@/lib/customer-rules";
import {CHIP_LABELS} from "@/lib/chip-rules";
import {formatDateTimeBR} from "@/lib/datetime";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@/components/ui/select";
type Line={id:string;revision:number;client_id?:string|null;msisdn:string|null;iccid:string;status:keyof typeof CHIP_LABELS};
export function CustomerLines({customer,onSaved}:{customer:Customer;onSaved:()=>void}){
 const get=useServerFn(linkedLinesFn),search=useServerFn(assignmentSearchFn),clients=useServerFn(customersFn),change=useServerFn(changeHolderFn);
 const [page,setPage]=useState(0),[q,setQ]=useState(""),[searchPage,setSearchPage]=useState(0),[targetQ,setTargetQ]=useState(""),[target,setTarget]=useState(""),[reason,setReason]=useState<typeof HOLDER_REASONS[number]|"">(""),[pending,setPending]=useState<{line:Line;mode:"link"|"unlink"|"transfer"}|null>(null);
 const linked=useQuery({queryKey:["customer-details",customer.id,"linked",page],queryFn:()=>get({data:{id:customer.id,page}})});
 const found=useQuery({queryKey:["assignment-search",q,searchPage],queryFn:()=>search({data:{q:normalizeLineSearch(q),page:searchPage}}),enabled:true});
 const dest=useQuery({queryKey:["customer-options",targetQ],queryFn:()=>clients({data:{q:targetQ,status:"ativos"}}),enabled:pending?.mode==="transfer"});
 const m=useMutation({mutationFn:async()=>{if(!pending||!reason)throw new Error("Informe o motivo.");if(!canChangeChipHolder(pending.line.status))throw new Error(HOLDER_BLOCKED_MESSAGE);return change({data:{chip:pending.line.id,revision:pending.line.revision,expected:pending.line.client_id??null,customer:pending.mode==="unlink"?null:pending.mode==="link"?customer.id:target,reason}});},onSuccess:()=>{setPending(null);linked.refetch();found.refetch();onSaved();}});
 function begin(line:Line,mode:"link"|"unlink"|"transfer"){m.reset();setTarget("");setTargetQ("");setReason("");setPending({line,mode});}
 return <section className="space-y-3 border-t pt-4"><h2 className="font-semibold">Linhas vinculadas</h2>
 {linked.isPending&&<p>Carregando…</p>}{linked.error&&<p className="text-destructive">{linked.error.message}</p>}
 {linked.data?.rows.length===0&&<p className="text-sm text-muted-foreground">Nenhuma linha vinculada.</p>}
 {linked.data?.rows.map(l=><div key={l.id} className="space-y-2 border-b py-2 text-sm"><p className="break-all">{l.msisdn??"Sem linha"} · ICCID {l.iccid} · {CHIP_LABELS[l.status]}</p><p>Vínculo: {l.linked_at?formatDateTimeBR(l.linked_at):"Data não registrada"}</p>{!canChangeChipHolder(l.status)&&<p className="text-muted-foreground">{HOLDER_BLOCKED_MESSAGE}</p>}<div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" disabled={m.isPending||!canChangeChipHolder(l.status)} onClick={()=>begin(l,"unlink")}>Desvincular</Button><Button type="button" variant="outline" size="sm" disabled={m.isPending||!canChangeChipHolder(l.status)} onClick={()=>begin(l,"transfer")}>Transferir titularidade</Button></div></div>)}
 <div className="flex justify-between"><Button type="button" size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><Button type="button" size="sm" variant="outline" disabled={(page+1)*25>=(linked.data?.total??0)} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>
 <h2 className="font-semibold">Vincular chip (opcional)</h2><p className="text-sm text-muted-foreground">Selecione uma linha disponível ou use a busca para localizar um chip cadastrado.</p><Label htmlFor="holder-search">Buscar linha para vínculo</Label><Input id="holder-search" placeholder="MSISDN, ICCID ou IMEI" value={q} maxLength={100} onChange={e=>{setQ(e.target.value);setSearchPage(0);}}/>
 {found.error&&<p className="text-destructive">{found.error.message}</p>}
 {found.isPending&&<p className="text-sm text-muted-foreground">Carregando chips…</p>}{found.data?.rows.length===0&&<p className="text-sm text-muted-foreground">Nenhum chip encontrado.</p>}{found.data?.rows.map(l=><div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="break-all">{l.msisdn??"—"} · {l.iccid} · IMEI {l.imei??"—"} · {CHIP_LABELS[l.status]} · {l.client_id===customer.id?"Vinculada a este cliente":l.client_id?"Vinculada a outro cliente":!canChangeChipHolder(l.status)?HOLDER_BLOCKED_MESSAGE:"Sem vínculo"}</span><Button type="button" size="sm" variant="outline" disabled={!!l.client_id||!customer.active||!canChangeChipHolder(l.status)||m.isPending} onClick={()=>begin(l,"link")}>Vincular</Button></div>)}
 {<div className="flex justify-between"><Button type="button" size="sm" variant="outline" disabled={!searchPage} onClick={()=>setSearchPage(p=>p-1)}>Anterior</Button><span className="text-xs text-muted-foreground">{found.data?.total??0} chips · Página {searchPage+1}</span><Button type="button" size="sm" variant="outline" disabled={(searchPage+1)*25>=(found.data?.total??0)} onClick={()=>setSearchPage(p=>p+1)}>Próxima</Button></div>}
 {pending&&<div className="space-y-3 rounded-lg border p-3"><h3 className="font-semibold">Confirmar {pending.mode==="unlink"?"desvinculação":pending.mode==="transfer"?"transferência de titularidade":"vínculo"}</h3><p className="text-sm break-all">ICCID {pending.line.iccid}. Nenhuma linha será excluída.</p>
 {pending.mode==="transfer"&&<><Label htmlFor="holder-target">Novo cliente</Label><Input id="holder-target" placeholder="Nome, CPF/CNPJ ou e-mail" value={targetQ} onChange={e=>setTargetQ(e.target.value)}/><Select value={target} onValueChange={setTarget}><SelectTrigger aria-label="Novo cliente"><SelectValue placeholder="Selecione"/></SelectTrigger><SelectContent>{dest.data?.rows.filter(c=>c.id!==customer.id).map(c=><SelectItem key={c.id} value={c.id}>{c.name} · {c.document}</SelectItem>)}</SelectContent></Select></>}
 <Label>Motivo obrigatório</Label><Select value={reason} onValueChange={v=>setReason(v as typeof reason)}><SelectTrigger aria-label="Motivo"><SelectValue placeholder="Selecione"/></SelectTrigger><SelectContent>{HOLDER_REASONS.map(r=><SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
 {m.error&&<p className="text-destructive">{m.error.message}</p>}<div className="flex gap-2"><Button type="button" variant="outline" disabled={m.isPending} onClick={()=>setPending(null)}>Voltar</Button><Button type="button" disabled={m.isPending||!reason||(pending.mode==="transfer"&&!target)} onClick={()=>m.mutate()}>Confirmar</Button></div></div>}
 </section>;
}
