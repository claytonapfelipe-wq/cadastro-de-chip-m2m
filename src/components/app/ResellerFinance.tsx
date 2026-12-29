import { installmentPreview } from "@/lib/reseller-finance-rules";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CreditCard, ReceiptText } from "lucide-react";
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
  const d=q.isError?undefined:q.data;
  const [filter,setFilter]=useState("");
  const [search,setSearch]=useState("");
  const rows=(d?.rows??[]).filter(r=>(!filter||r.status_pagamento===filter)&&r.nome.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>b.overdue-a.overdue||b.receber_cents-a.receber_cents);
  return <section className="space-y-3">
    <div>
      <h2 className="text-lg font-semibold">Financeiro da competência</h2>
      <p className="text-xs text-muted-foreground">
        Faturas e avulsas da competência, mais parcelas com vencimento no mês. Recebimentos seguem a cobrança, mesmo quando pagos em outro mês.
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
          ["Previsão a emitir",d.forecast,"Contratos ativos sem fatura"],
          ["Recebido",d.paid_cents,"Baixas das cobranças selecionadas"],
          ["A vencer",d.receivable_cents-d.overdue,"Inclui vencimentos de hoje"],
          ["Vencido",d.overdue,"Saldo em atraso"],
        ].map(([label,value,sub])=><Card key={label}><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className={label==="Vencido" && Number(value)>0?"text-xl font-bold text-destructive":"text-xl font-bold"}>{moeda(Number(value))}</p>
          <p className="text-xs text-muted-foreground">{sub}</p>
        </CardContent></Card>)}
      </div>
      <Card><CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Total a receber · {moeda(d.receivable_cents)}</h3>
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Buscar revendedor" aria-label="Buscar revendedor" className="w-48" value={search} onChange={e=>setSearch(e.target.value)}/>
            <select aria-label="Filtrar situação" className="rounded-md border bg-background p-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}>
              <option value="">Todas as situações</option>
              {Object.entries(statusPagamento).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-right text-sm tabular-nums">
            <thead><tr className="border-b text-xs text-muted-foreground">
              <th className="p-2 text-left">Revendedor</th>
              {["A emitir","Recebido","A vencer","Vencido","Margem das linhas","Situação"].map(t=><th key={t} className="p-2">{t}</th>)}
            </tr></thead>
            <tbody>{rows.map(r=><tr key={r.id} className="border-b last:border-0">
              <td className="p-2 text-left">
                <span className="font-medium">{r.nome}</span>
                <p className="text-xs text-muted-foreground">{r.faturas} faturas · {r.cobrancas_manuais} avulsas · {r.parcelas} parcelas</p>
              </td>
              <td className="p-2">{r.forecast ? moeda(r.forecast) : "—"}</td>
              <td className="p-2">{moeda(r.pago_cents)}</td>
              <td className="p-2">{moeda(r.receber_cents-r.overdue)}</td>
              <td className={r.overdue?"p-2 font-semibold text-destructive":"p-2"}>{moeda(r.overdue)}</td>
              <td className="p-2">
                {r.margin!==null ? moeda(r.margin) : "—"}
                <p className="text-xs text-muted-foreground">{r.source==="legacy"?"Sem histórico":r.missing? `${r.missing} sem custo`:r.margin===null?"":r.source==="archive"?"Fechamento":"Estimativa"}</p>
              </td>
              <td className="p-2"><Badge variant={r.overdue?"destructive":"outline"}>{statusPagamento[r.status_pagamento]}</Badge></td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <p className="p-4 text-sm">Nenhum revendedor encontrado.</p>}
        </div>
        <p className="text-xs text-muted-foreground">Margem das linhas = repasse dos chips menos custo do fornecedor. Exclui veículos, taxas, serviços e demais despesas. Os filtros afetam apenas a tabela.</p>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Recebido e a receber por origem</summary>
          {[
            ["Faturas",d.invoices_paid_cents,d.invoices_receivable_cents],
            ["Avulsas",d.manual_paid_cents,d.manual_receivable_cents],
            ["Carnês",d.installments_paid_cents,d.installments_receivable_cents]
          ].map(([name,paid,due])=><p className="mt-2" key={name}>{name} · {moeda(Number(paid))} recebidos · {moeda(Number(due))} a receber</p>)}
        </details>
      </CardContent></Card>
    </>}
  </section>;
}

export function ResellerInstallmentsPanel({resellerId,ownerName,ownerDocument,history}:{resellerId:string;ownerName:string;ownerDocument:string;history:boolean}){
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
  const refresh=()=>{void qc.invalidateQueries({queryKey:["reseller-review",resellerId]});void qc.invalidateQueries({queryKey:["reseller-installments",resellerId]});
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
  const preview=installmentPreview(total,Number(count));
  const valid=description.trim().length>=3&&preview&&Boolean(date);
  return <section className="space-y-3 rounded-lg border p-4">
    <div className="flex items-center gap-2"><ReceiptText className="size-5"/><h3 className="font-semibold">Carnês de serviços e produtos</h3></div>
    <p className="text-xs text-muted-foreground">
      Cobrança avulsa com parcelas independentes da mensalidade de rastreamento.
      {history ? "Para criar um carnê, acesse Serviços → Parcelamentos." : "O registro não envia boleto ou Pix."}
      Não duplique serviços já incluídos na fatura mensal.
    </p>
    {!history && <>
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
    {preview && <p className="text-sm">Total {moeda(preview.cents)} · {Number(count)>1 && (Number(count)-1)+" × "+moeda(preview.regular)+" + "}1 × {moeda(preview.last)}</p>}
    {total&&!preview&&<p role="alert">Revise o valor e a quantidade. Cada parcela deve ter ao menos um centavo.</p>}
    <Button disabled={!valid||m.isPending} onClick={()=>m.mutate()}>
      <CreditCard className="mr-2 size-4"/>{m.isPending?"Registrando…":"Gerar carnê"}
    </Button></>}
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
