import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock, AlertCircle, XCircle, Cpu, Building2, Truck, FileSpreadsheet, ClipboardCheck } from "lucide-react";
import { listChipsFn } from "@/lib/api/chips.functions";
import { conferencesFn } from "@/lib/api/conferences.functions";
import { chipFilterSchema } from "@/lib/chip-rules";
import { conferenceFilter } from "@/lib/conference-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Card, CardContent } from "@/components/ui/card";
import { StockAlerts } from "@/components/app/StockAlerts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
export const Route = createFileRoute("/_authenticated/painel")({ component: Painel, head:()=>({meta:[{title:"Dashboard | Carblock Rastreadores"}]}) });
function Painel(){
 const {me}=Route.useRouteContext();
 const chips=useQuery({queryKey:["dashboard","chips"],queryFn:()=>listChipsFn({data:chipFilterSchema.parse({})}),refetchOnMount:"always"});
 const pending=useQuery({queryKey:["dashboard","conferences"],queryFn:()=>conferencesFn({data:conferenceFilter.parse({})}),refetchOnMount:"always",refetchInterval:60000});
 const stats=[{key:"ativo",label:"Chips ativos",Icon:Activity},{key:"aguardando_ativacao",label:"Aguardando ativação",Icon:Clock},{key:"em_cancelamento",label:"Em cancelamento",Icon:AlertCircle},{key:"cancelado",label:"Cancelados",Icon:XCircle}] as const;
 return <div className="space-y-7">
 <div><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Cadastro de Chips M2M</p><h1 className="mt-2 text-3xl font-bold tracking-tight">Olá, {me.full_name.split(" ")[0]}</h1><p className="mt-1 text-sm text-muted-foreground">Acompanhe a operação e os cancelamentos pendentes.</p></div>
 <StockAlerts/>
 <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{stats.map(({key,label,Icon})=><Link key={key} to="/chips" search={chipFilterSchema.parse({status:key})}><Card className="h-full transition-shadow hover:shadow-md"><CardContent className="p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted-foreground">{label}</span><span className={"status-"+key+" rounded-xl p-2"}><Icon className="h-5 w-5"/></span></div>{chips.isPending?<Skeleton className="mt-3 h-8 w-16"/>:<p className="mt-3 text-3xl font-bold tabular-nums">{chips.data?.counts[key]??"—"}</p>}</CardContent></Card></Link>)}</div>
 {chips.isError&&<p role="alert" className="text-sm text-destructive">Não foi possível carregar os indicadores. <Button variant="outline" size="sm" onClick={()=>chips.refetch()}>Tentar novamente</Button></p>}
 <Card><CardContent className="p-4 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-lg">Conferências pendentes</h2><p className="text-sm text-muted-foreground">{pending.data ? pending.data.pending+" pendente(s) · "+pending.data.overdue+" atrasada(s)" : "Acompanhamento de cancelamentos"}</p></div><Button asChild variant="outline"><Link to="/conferencias" search={conferenceFilter.parse({})}>Ver conferências</Link></Button></div>
 {pending.isPending?<Skeleton className="mt-5 h-24 w-full"/>:pending.isError?<p role="alert" className="mt-4 text-destructive text-sm">Erro ao carregar conferências. <Button size="sm" variant="outline" onClick={()=>pending.refetch()}>Tentar novamente</Button></p>:!pending.data?.rows.length?<div className="py-10 text-center text-sm text-muted-foreground"><ClipboardCheck className="mx-auto mb-3 h-8 w-8"/>Nenhuma conferência pendente.</div>:<div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-muted-foreground"><th className="p-3">Linha / ICCID</th><th className="p-3">Operadora</th><th className="p-3">Prazo</th><th className="p-3">Situação</th></tr></thead><tbody>{pending.data.rows.slice(0,8).map(c=><tr key={c.id} className="border-b"><td className="p-3">{c.msisdn||c.iccid}</td><td className="p-3">{c.carrier_name}</td><td className="p-3 whitespace-nowrap">{formatDateTimeBR(c.deadline)}</td><td className="p-3"><span className={(c.overdue_seconds>0?"status-atrasado":"status-em_cancelamento")+" rounded-full px-2 py-1 text-xs whitespace-nowrap"}>{c.overdue_seconds>0?"Conferência atrasada":"No prazo"}</span></td></tr>)}</tbody></table></div>}</CardContent></Card>
 <section><h2 className="mb-3 text-lg font-semibold">Acesso rápido</h2><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{([{to:"/chips",label:"Chips M2M",Icon:Cpu,search:chipFilterSchema.parse({})},{to:"/clientes",label:"Clientes",Icon:Building2,search:{}},{to:"/fornecedores",label:"Fornecedores",Icon:Truck,search:{}},{to:"/importacao",label:"Importar / Exportar",Icon:FileSpreadsheet,search:{}}] as const).map(({to,label,Icon,search})=><Link key={to} to={to} search={search as never}><Card className="hover:shadow-md"><CardContent className="flex items-center gap-3 p-4"><Icon className="h-5 w-5 shrink-0 text-[#7070FF]"/><span className="text-sm font-semibold">{label}</span></CardContent></Card></Link>)}</div></section></div>;
}
