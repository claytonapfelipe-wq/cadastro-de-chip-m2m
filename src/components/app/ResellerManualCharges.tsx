import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Receipt, CheckCircle2 } from "lucide-react";
import {
 listResellerManualChargesFn, recordResellerManualChargeFn, markResellerManualChargePaidFn
} from "@/lib/api/reseller-manual-charges.functions";
import { formatBRL } from "@/lib/reseller-calculator";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert,AlertDescription } from "@/components/ui/alert";

export function ResellerManualCharges({resellerId,competence,history}:{resellerId:string;competence:string;history:boolean}){
 const qc=useQueryClient();
 const listar=useServerFn(listResellerManualChargesFn),registrar=useServerFn(recordResellerManualChargeFn),
    quitar=useServerFn(markResellerManualChargePaidFn);
 const [showForm,setShowForm]=useState(false),[description,setDescription]=useState(""),
 [amount,setAmount]=useState(""),[dueDate,setDueDate]=useState(""),
 [reference,setReference]=useState(""),[notes,setNotes]=useState(""),
 [month,setMonth]=useState(competence),[confirmId,setConfirmId]=useState<string|null>(null);
 const q=useQuery({queryKey:["reseller-manual-charges",resellerId],
    queryFn:()=>listar({data:{reseller:resellerId}}),refetchInterval:30000});
 const invalidate=()=>{
   for(const key of ["reseller-review","reseller-manual-charges","reseller-finance-summary","reseller-invoices",
     "reseller-dashboard","invoice-list","avisos-admin"]) void qc.invalidateQueries({queryKey:[key]});
 };
 const cents=Math.round(Number(amount.replace(",","."))*100);
 const valid=description.trim().length>=3&&Number.isInteger(cents)&&cents>0&&
    Boolean(dueDate)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
 const create=useMutation({
   mutationFn:()=>registrar({data:{reseller:resellerId,competence:month,description,
     amount_cents:cents,due_date:dueDate,reference,notes}}),
   onSuccess:(r)=>{toast.success(`Cobrança interna nº ${r.number} registrada como em aberto.`);
     setShowForm(false);setDescription("");setAmount("");setDueDate("");setReference("");setNotes("");invalidate();},
   onError:(e:Error)=>toast.error(e.message),
 });
 const pay=useMutation({
   mutationFn:(charge:string)=>quitar({data:{charge,notes:""}}),
   onSuccess:()=>{toast.success("Pagamento registrado e dashboard atualizado.");setConfirmId(null);invalidate();},
   onError:(e:Error)=>toast.error(e.message),
 });
 const data=q.data??[];
 const abertas=data.filter(i=>i.status==="aberta");
 const pagas=data.filter(i=>i.status==="paga");
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const dt=(date:string)=>date.split("-").reverse().join("/");
 return <section className="space-y-3 rounded-lg border p-4">
   <div className="flex flex-wrap items-center justify-between gap-2">
     <div className="flex items-center gap-2">
       <Receipt className="size-5"/>
       <div><h3 className="font-semibold">Cobranças avulsas</h3>
         <p className="text-xs text-muted-foreground">Cobranças externas de todas as competências. {history && "Para lançar, acesse Serviços → Avulsos."}</p>
       </div>
     </div>
     {!history && <Button onClick={()=>setShowForm(v=>!v)} variant={showForm?"outline":"default"}>
       {showForm?"Fechar formulário":"Registrar cobrança"}
     </Button>}
   </div>
   {showForm&&<Card><CardContent className="space-y-3 p-4">
     <p className="text-sm font-medium">Cobrança já gerada externamente — registrar no CarBlock</p>
     <div className="grid gap-3 sm:grid-cols-2">
       <div className="space-y-1"><Label>Competência *</Label>
         <Input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></div>
       <div className="space-y-1"><Label>Vencimento *</Label>
         <Input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></div>
       <div className="space-y-1"><Label>Valor total (R$) *</Label>
         <Input inputMode="decimal" placeholder="150,00" value={amount} onChange={e=>setAmount(e.target.value)}/></div>
       <div className="space-y-1"><Label>Número da fatura externa (opcional)</Label>
         <Input maxLength={80} value={reference} onChange={e=>setReference(e.target.value)}
           placeholder="Ex.: FAT-2026-125"/></div>
       <div className="space-y-1 sm:col-span-2"><Label>Descrição da cobrança *</Label>
         <Textarea rows={2} maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}
           placeholder="Ex.: Mensalidade de rastreamento de 15 veículos, dezembro de 2026"/></div>
       <div className="space-y-1 sm:col-span-2"><Label>Observações internas (opcional)</Label>
         <Textarea rows={2} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></div>
     </div>
     <p className="text-xs text-muted-foreground">O botão cria somente o registro interno como em aberto. Não gera Pix, boleto, carnê, fatura externa ou notificações ao revendedor.</p>
     <Button disabled={!valid||create.isPending} onClick={()=>create.mutate()}>
       {create.isPending?"Registrando…":"Confirmar registro da cobrança"}
     </Button>
   </CardContent></Card>}
   {q.isError&&<Alert variant="destructive"><AlertDescription>Falha ao carregar cobranças: {q.error.message}</AlertDescription></Alert>}
   {q.isPending&&<p className="text-sm text-muted-foreground">Consultando cobranças internas…</p>}
   {q.isSuccess&&<div className="flex flex-wrap gap-3 text-sm">
     <span>Em aberto: <strong>{abertas.length}</strong></span>
     <span>Pagas: <strong>{pagas.length}</strong></span>
     <span>A receber: <strong>{formatBRL(abertas.reduce((s,x)=>s+x.total_cents,0))}</strong></span>
   </div>}
   <div className="space-y-2">
     {q.isSuccess&&data.length===0&&<p className="text-sm text-muted-foreground">Nenhuma cobrança registrada manualmente para este revendedor.</p>}
     {data.map(charge=><div key={charge.id} className="space-y-2 rounded-lg border p-3">
       <div className="flex flex-wrap justify-between gap-2">
         <div><p className="font-medium">Cobrança nº {charge.number} — {charge.description}</p>
           <p className="text-xs text-muted-foreground">
             Competência {charge.competence} · Vencimento {dt(charge.due_date)}
             {charge.reference?` · Referência ${charge.reference}`:""}
           </p></div>
         <div className="flex items-center gap-2">
           <span className="font-semibold">{formatBRL(charge.total_cents)}</span>
           <Badge variant={charge.status==="paga"?"default":"outline"}>
             {charge.status==="paga"?"Paga":charge.due_date<today?"Vencida":"Em aberto"}
           </Badge>
         </div>
       </div>
       {charge.status==="paga"?<p className="text-xs text-muted-foreground">
         Pagamento confirmado {charge.paid_at?new Date(charge.paid_at).toLocaleString("pt-BR"):""}.
       </p>:<div className="flex flex-wrap items-center gap-2">
         {confirmId===charge.id?<><span className="text-xs font-medium">Confirmar recebimento integral de {formatBRL(charge.total_cents)}?</span>
           <Button size="sm" disabled={pay.isPending} onClick={()=>pay.mutate(charge.id)}>
             <CheckCircle2 className="mr-1 size-4"/>Confirmar pagamento
           </Button>
           <Button size="sm" variant="outline" onClick={()=>setConfirmId(null)}>Voltar</Button></>:
           <Button size="sm" variant="outline" onClick={()=>setConfirmId(charge.id)}>Marcar como paga</Button>}
       </div>}
     </div>)}
   </div>
 </section>;
}
