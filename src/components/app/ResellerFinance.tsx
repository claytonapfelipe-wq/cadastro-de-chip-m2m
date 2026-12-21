import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CreditCard, Wallet, CalendarClock, ReceiptText } from "lucide-react";
import {
  resellerFinanceSummaryFn, resellerInstallmentsFn,
  createResellerInstallmentFn, payResellerInstallmentFn,
} from "@/lib/api/reseller-finance.functions";
import { formatBRL } from "@/lib/reseller-calculator";
import { gerarCarnePdf } from "@/lib/reseller-installment-pdf";
import { deliverFile } from "@/lib/file-exports";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select,SelectTrigger,SelectValue,SelectContent,SelectItem } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";

const moeda=(v:number)=>formatBRL(Number(v)||0);
const statusPagamento:Record<string,string>={
  pago:"Pago",em_aberto:"Em aberto",vencido:"Vencido",sem_cobranca:"Sem cobrança emitida"
};

export function ResellerFinancialDashboard({competence}:{competence:string}){
  const consultar=useServerFn(resellerFinanceSummaryFn);
  const q=useQuery({
    queryKey:["reseller-finance-summary",competence],
    queryFn:()=>consultar({data:{competence}}),
    refetchInterval:30000,
  });
  const d=q.data;
  return <section className="space-y-3">
    <div>
      <h2 className="text-lg font-semibold">Financeiro real e situação das linhas</h2>
      <p className="text-xs text-muted-foreground">
        Faturas emitidas da competência escolhida e carnês avulsos cadastrados (todas as parcelas).
        Faturamento previsto não é pagamento recebido. Nenhuma cobrança é presumida.
      </p>
    </div>
    {q.isError && <Alert variant="destructive"><AlertDescription>
      Não foi possível consultar o financeiro. Os valores não foram substituídos por zeros.
      <Button size="sm" variant="outline" className="ml-2" onClick={()=>void q.refetch()}>Recarregar</Button>
    </AlertDescription></Alert>}
    {q.isPending && <p className="text-sm text-muted-foreground">Consultando faturas, parcelas e chips…</p>}
    {d && <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {label:"Valores registrados como pagos",value:moeda(d.paid_cents),sub:"Faturas + carnês; histórico de baixas"},
          {label:"Valores ainda a receber",value:moeda(d.receivable_cents),sub:"Saldos das cobranças registradas"},
          {label:"Revendedores que pagaram",value:String(d.paid_resellers),sub:"Com todas as cobranças consideradas quitadas"},
          {label:"Revendedores com valores em aberto",value:String(d.unpaid_resellers),sub:"Inclui vencidos e a vencer"},
          {label:"Sem cobrança registrada",value:String(d.without_bills),sub:"Não significa inadimplência"},
          {label:"Linhas ativas",value:String(d.lines.ativas),sub:"Vinculadas atualmente"},
          {label:"Linhas em cancelamento",value:String(d.lines.em_cancelamento),sub:"Vinculadas atualmente"},
          {label:"Aguardando reativação",value:String(d.lines.reativacao),sub:"Reativação solicitada"},
          {label:"Linhas canceladas",value:String(d.lines.canceladas),sub:"Ainda vinculadas ao revendedor"},
          {label:"Cobranças internas recebidas",value:moeda(d.manual_paid_cents),sub:"Competência "+competence},
          {label:"Cobranças internas a receber",value:moeda(d.manual_receivable_cents),sub:"Competência "+competence},
          {label:"Faturas recebidas",value:moeda(d.invoices_paid_cents),sub:"Competência "+competence},
          {label:"Faturas a receber",value:moeda(d.invoices_receivable_cents),sub:"Competência "+competence},
          {label:"Carnês a receber",value:moeda(d.installments_receivable_cents),sub:"Parcelas avulsas de todos os períodos"},
        ].map(item=><Card key={item.label}><CardContent className="p-3">
          <p className="text-xs text-muted-foreground">{item.label}</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{item.value}</p>
          <p className="text-xs text-muted-foreground">{item.sub}</p>
        </CardContent></Card>)}
      </div>
      <Card><CardContent className="space-y-3 p-4">
        <h3 className="font-semibold">Situação financeira por revendedor</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[690px] text-left text-sm">
            <thead><tr className="border-b text-xs text-muted-foreground">
              <th className="p-2">Revendedor</th><th className="p-2">Faturas / Cobranças internas / Carnês</th>
              <th className="p-2 text-right">Pago</th><th className="p-2 text-right">A receber</th>
              <th className="p-2 text-right">Ativas</th><th className="p-2 text-right">Canceladas</th>
              <th className="p-2 text-right">Reativação</th><th className="p-2">Situação</th>
            </tr></thead>
            <tbody>{d.rows.map(r=><tr key={r.id} className="border-b last:border-0">
              <td className="p-2 font-medium">{r.nome}</td>
              <td className="p-2">{r.faturas} faturas / {r.cobrancas_manuais} internas / {r.parcelas} parcelas</td>
              <td className="p-2 text-right tabular-nums">{moeda(r.pago_cents)}</td>
              <td className="p-2 text-right tabular-nums">{moeda(r.receber_cents)}</td>
              <td className="p-2 text-right">{r.linhas.ativas}</td>
              <td className="p-2 text-right">{r.linhas.canceladas}</td>
              <td className="p-2 text-right">{r.linhas.reativacao}</td>
              <td className="p-2"><Badge variant={r.status_pagamento==="pago"?"default":"outline"}>
                {statusPagamento[r.status_pagamento]??r.status_pagamento}
              </Badge></td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          “Sem cobrança emitida” não significa que o revendedor não pagou.
          Linhas desvinculadas não aparecem no estoque atual de cada revendedor.
        </p>
      </CardContent></Card>
    </>}
  </section>;
}

export function ResellerInstallmentsPanel({resellerId,ownerName,ownerDocument}:{resellerId:string;ownerName:string;ownerDocument:string}){
  const qc=useQueryClient();
  const listar=useServerFn(resellerInstallmentsFn);
  const criar=useServerFn(createResellerInstallmentFn);
  const pagar=useServerFn(payResellerInstallmentFn);
  const [kind,setKind]=useState<"produto"|"servico">("servico");
  const [description,setDescription]=useState("");
  const [notes,setNotes]=useState("");
  const [cadence,setCadence]=useState<"semanal"|"quinzenal"|"mensal">("mensal");
  const [total,setTotal]=useState("");
  const [count,setCount]=useState("2");
  const [date,setDate]=useState("");
  const q=useQuery({queryKey:["reseller-installments",resellerId],queryFn:()=>listar({data:{reseller:resellerId}}),refetchInterval:30000});
  const refresh=()=>{void qc.invalidateQueries({queryKey:["reseller-installments",resellerId]});
    void qc.invalidateQueries({queryKey:["reseller-finance-summary"]});};
  const m=useMutation({
    mutationFn:()=>criar({data:{reseller:resellerId,kind,description,notes,cadence,
      total_cents:Math.round(Number(total.replace(",","."))*100),
      installments_count:Number(count),first_due_date:date}}),
    onSuccess:()=>{toast.success("Carnê criado. Nenhum pagamento foi enviado automaticamente.");setDescription("");setNotes("");setTotal("");refresh();},
    onError:(e:Error)=>toast.error(e.message)
  });
  const mPay=useMutation({
    mutationFn:(a:{installment:string;amount_cents:number})=>pagar({data:a}),
    onSuccess:()=>{toast.success("Baixa registrada com histórico de auditoria.");refresh();},
    onError:(e:Error)=>toast.error(e.message),
  });
  const valid=description.trim().length>=3&&Number(total.replace(",","."))>0&&
    Number(count)>=1&&Number(count)<=60&&Boolean(date);
  return <section className="space-y-3 rounded-lg border p-4">
    <div className="flex items-center gap-2"><ReceiptText className="size-5"/><h3 className="font-semibold">Carnês de serviços e produtos</h3></div>
    <p className="text-xs text-muted-foreground">
      Cobrança avulsa com parcelas independentes da mensalidade de rastreamento.
      O carnê registra vencimentos e baixas; não emite automaticamente boleto bancário nem Pix.
      Não duplique serviços já incluídos na fatura mensal.
    </p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label>Tipo</Label>
        <Select value={kind} onValueChange={v=>setKind(v as "produto"|"servico")}><SelectTrigger><SelectValue/></SelectTrigger>
        <SelectContent><SelectItem value="servico">Serviço</SelectItem><SelectItem value="produto">Produto</SelectItem></SelectContent></Select>
      </div>
      <div className="space-y-1"><Label>Periodicidade</Label>
        <Select value={cadence} onValueChange={v=>setCadence(v as typeof cadence)}><SelectTrigger><SelectValue/></SelectTrigger>
        <SelectContent><SelectItem value="semanal">Semanal — 7 dias</SelectItem><SelectItem value="quinzenal">Quinzenal — 15 dias</SelectItem><SelectItem value="mensal">Mensal — mês a mês</SelectItem></SelectContent></Select>
      </div>
      <div className="space-y-1 sm:col-span-2"><Label>Descrição do serviço ou produto *</Label>
        <Textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)}
          placeholder="Ex.: fornecimento de 5 rastreadores 4G com programação e configuração"/>
      </div>
      <div className="space-y-1"><Label>Valor total (R$) *</Label>
        <Input inputMode="decimal" placeholder="250,00" value={total} onChange={e=>setTotal(e.target.value)}/>
      </div>
      <div className="space-y-1"><Label>Número de parcelas *</Label>
        <Input type="number" min={1} max={60} value={count} onChange={e=>setCount(e.target.value)}/>
      </div>
      <div className="space-y-1"><Label>Vencimento da primeira parcela *</Label>
        <Input type="date" value={date} onChange={e=>setDate(e.target.value)}/>
      </div>
      <div className="space-y-1"><Label>Observação (opcional)</Label>
        <Input value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Referência do pedido"/>
      </div>
    </div>
    <Button disabled={!valid||m.isPending} onClick={()=>m.mutate()}>
      <CreditCard className="mr-2 size-4"/>{m.isPending?"Registrando…":"Gerar carnê"}
    </Button>
    {q.isError&&<Alert variant="destructive"><AlertDescription>{q.error.message}</AlertDescription></Alert>}
    {q.isPending&&<p className="text-xs text-muted-foreground">Carregando carnês…</p>}
    {(q.data??[]).map(plan=><div key={plan.id} className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-medium">{plan.description}</p>
          <p className="text-xs text-muted-foreground">{plan.cadence} · {plan.installments_count} parcelas · {moeda(plan.total_cents)}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{plan.kind}</Badge>
          <Button size="sm" variant="outline" onClick={async()=>{
            try{
              const blob=await gerarCarnePdf(plan,{nome:ownerName,documento:ownerDocument});
              deliverFile(blob,`CarBlock-Carne-${plan.id.slice(0,8)}.pdf`);
            }catch(e){toast.error(e instanceof Error?e.message:"Falha ao gerar PDF do carnê.");}
          }}>Imprimir carnê PDF</Button>
        </div>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="border-b text-left"><th className="p-2">Parcela</th><th className="p-2">Vencimento</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Pago</th><th className="p-2 text-right">Restante</th><th className="p-2"/></tr></thead>
        <tbody>{plan.installments.map(item=>{
          const remaining=Number(item.amount_cents)-Number(item.paid_cents);
          return <tr key={item.id} className="border-b last:border-0">
            <td className="p-2">{item.installment_no}/{plan.installments_count}</td>
            <td className="p-2">{item.due_date.split("-").reverse().join("/")}</td>
            <td className="p-2 text-right">{moeda(item.amount_cents)}</td>
            <td className="p-2 text-right">{moeda(item.paid_cents)}</td>
            <td className="p-2 text-right">{moeda(remaining)}</td>
            <td className="p-2 text-right">{remaining>0?<Button variant="outline" size="sm" disabled={mPay.isPending}
              onClick={()=>mPay.mutate({installment:item.id,amount_cents:remaining})}>Registrar quitação</Button>:
              <Badge>Quitada</Badge>}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </div>)}
  </section>;
}
