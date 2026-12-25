import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, FileText, Trash2, Download } from "lucide-react";
import { toast } from "sonner";
import { createResellerServiceOrderFn,listResellerServiceOrdersFn } from "@/lib/api/reseller-service-orders.functions";
import { gerarOrdemServicoPdf, type ContratanteOrdem } from "@/lib/reseller-service-order-pdf";
import { deliverFile } from "@/lib/file-exports";
import { formatBRL } from "@/lib/reseller-calculator";
import { Card,CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert,AlertDescription } from "@/components/ui/alert";

type Item={description:string;quantity:number;unit_cents:number};
const blank:Item={description:"",quantity:1,unit_cents:0};
export function ResellerServiceOrders({resellerId,company}:{resellerId:string;company:ContratanteOrdem}){
 const qc=useQueryClient(),list=useServerFn(listResellerServiceOrdersFn),create=useServerFn(createResellerServiceOrderFn);
 const [date,setDate]=useState(""),[title,setTitle]=useState(""),[location,setLocation]=useState(""),
 [technician,setTechnician]=useState(""),[notes,setNotes]=useState(""),[items,setItems]=useState<Item[]>([{...blank}]);
 const q=useQuery({queryKey:["reseller-service-orders",resellerId],queryFn:()=>list({data:{reseller:resellerId}}),refetchInterval:30000});
 const total=items.reduce((s,i)=>s+i.quantity*i.unit_cents,0);
 const baixar=async (order:{number:number;service_date:string;title:string;location?:string|null;technician?:string|null;notes?:string|null;items:Item[];total_cents:number})=>{
   try{const blob=await gerarOrdemServicoPdf(order,company);
     deliverFile(blob,`CarBlock-OS-${String(order.number).padStart(6,"0")}.pdf`);}
   catch(e){toast.error(e instanceof Error?e.message:"Erro ao montar PDF da OS.");}
 };
 const m=useMutation({
   mutationFn:()=>create({data:{reseller:resellerId,date,title,location,technician,notes,items}}),
   onSuccess:async data=>{
     saveFeedback.success(`OS nº ${data.number} salva no histórico.`);
     await baixar({number:data.number,service_date:date,title,location,technician,notes,items,total_cents:data.total_cents});
     setTitle("");setLocation("");setTechnician("");setNotes("");setItems([{...blank}]);
     void qc.invalidateQueries({queryKey:["reseller-service-orders",resellerId]});
   },
   onError:(e:Error) => saveFeedback.error(e)
 });
 const alterar=(index:number,field:keyof Item,value:string)=>{
   setItems(prev=>prev.map((item,i)=>i!==index?item:{
     ...item,[field]:field==="description"?value:field==="quantity"?Number(value):Math.round(Number(value.replace(",","."))*100)
   }));
 };
 const ready=Boolean(date)&&title.trim().length>=3&&items.length>0&&
   items.every(i=>i.description.trim().length>=3&&i.quantity>0&&Number.isInteger(i.quantity)&&i.unit_cents>=0);
 return <section className="space-y-4 rounded-lg border p-4">
   <div className="flex gap-2 items-center"><FileText className="size-5"/><h3 className="font-semibold">Ordem de Serviço / Relatório detalhado</h3></div>
   <p className="text-xs text-muted-foreground">Monte o documento com dados da CarBlock e da empresa contratante, discrimine cada serviço ou produto e gere um PDF numerado. A OS fica registrada, sem criar cobrança automaticamente.</p>
   <div className="grid gap-3 sm:grid-cols-2">
     <div className="space-y-1"><Label>Data do atendimento *</Label><Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
     <div className="space-y-1"><Label>Responsável técnico</Label><Input value={technician} onChange={e=>setTechnician(e.target.value)} placeholder="Nome do responsável"/></div>
     <div className="space-y-1 sm:col-span-2"><Label>Título da OS *</Label><Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex.: Instalação e ativação de rastreadores 4G"/></div>
     <div className="space-y-1 sm:col-span-2"><Label>Local de execução</Label><Input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Unidade, endereço ou atendimento remoto"/></div>
   </div>
   <div className="space-y-2">
     <h4 className="text-sm font-semibold">Itens executados ou fornecidos</h4>
     {items.map((item,i)=><div key={i} className="grid grid-cols-12 gap-2 rounded-md border p-2">
       <div className="col-span-12 sm:col-span-6 space-y-1"><Label>Descrição detalhada *</Label>
         <Textarea rows={2} value={item.description} onChange={e=>alterar(i,"description",e.target.value)} placeholder="O que foi realizado, equipamentos, identificação e resultado"/></div>
       <div className="col-span-4 sm:col-span-2 space-y-1"><Label>Qtd.</Label>
         <Input type="number" min={1} value={item.quantity} onChange={e=>alterar(i,"quantity",e.target.value)}/></div>
       <div className="col-span-6 sm:col-span-3 space-y-1"><Label>Valor unit. (R$)</Label>
         <Input type="number" min={0} step=".01" value={(item.unit_cents/100).toString()} onChange={e=>alterar(i,"unit_cents",e.target.value)}/></div>
       <div className="col-span-2 sm:col-span-1 flex items-end justify-end">
         <Button variant="ghost" size="icon" disabled={items.length===1} onClick={()=>setItems(a=>a.filter((_,j)=>j!==i))}><Trash2 className="size-4"/></Button></div>
       <div className="col-span-12 text-right text-xs text-muted-foreground">Subtotal: {formatBRL(item.quantity*item.unit_cents)}</div>
     </div>)}
     <Button size="sm" variant="outline" disabled={items.length>=30} onClick={()=>setItems(v=>[...v,{...blank}])}><Plus className="mr-1 size-4"/>Adicionar item</Button>
   </div>
   <div className="space-y-1"><Label>Observações, garantia, instruções ou conclusão</Label><Textarea value={notes} rows={3} onChange={e=>setNotes(e.target.value)}/></div>
   <div className="flex items-center justify-between gap-2 border-t pt-3"><span className="font-semibold">Total: {formatBRL(total)}</span>
     <Button disabled={!ready||m.isPending} onClick={()=>m.mutate()}>{m.isPending?"Salvando…":"Salvar OS e gerar PDF"}</Button>
   </div>
   {q.isError&&<Alert variant="destructive"><AlertDescription>{q.error.message}</AlertDescription></Alert>}
   {(q.data??[]).length>0&&<div className="space-y-2">
     <h4 className="font-semibold">Ordens de serviço emitidas</h4>
     {(q.data??[]).map(os=><div key={os.id} className="flex flex-wrap justify-between items-center gap-2 rounded-md border p-3">
       <div><p className="text-sm font-medium">OS nº {String(os.number).padStart(6,"0")} — {os.title}</p>
         <p className="text-xs text-muted-foreground">{os.service_date.split("-").reverse().join("/")} · {formatBRL(os.total_cents)}</p></div>
       <Button size="sm" variant="outline" onClick={()=>void baixar(os)}><Download className="mr-1 size-4"/>PDF</Button>
     </div>)}
   </div>}
 </section>;
}
