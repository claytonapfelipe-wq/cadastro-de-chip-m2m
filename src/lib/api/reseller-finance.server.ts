import { todayBR } from "@/lib/chip-rules";
import { chargeBalance, monthEnd } from "@/lib/reseller-finance-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { novoCarneSchema, pagarParcelaSchema } from "@/lib/reseller-finance-rules";
import { requireActiveUser } from "./suppliers.server";

type DB = SupabaseClient<Database>;
type Row = {
 id:string;reseller_id:string;plan_id:string;status:string;name:string;trade_name:string|null;
 legal_name:string|null;active:boolean;total_cents:number;paid_cents:number;amount_cents:number;
 due_date:string;created_at:string;kind:string;description:string;cadence:string;
 installments_count:number;first_due_date:string;installment_no:number;paid_at:string|null;notes:string|null;
};
const id = z.string().uuid();
const competenceSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

async function todasAsLinhas(db: any, table: string, cols: string, filters?: (q: any) => any): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; start < 200000; start += 1000) {
    let q = db.from(table).select(cols).order("id").range(start, start + 999);
    if (filters) q = filters(q);
    const r = await q;
    if (r.error) throw new Error(r.error.message);
    const items = (r.data ?? []) as Row[];
    rows.push(...items);
    if (items.length < 1000) return rows;
  }
  throw new Error("Limite da consulta financeira excedido; use filtros por competência.");
}

/** Faturas lançadas vs. expectativas. Não presume pagamento se não houve emissão. */
export async function resumoFinanceiroRevendedores(c: DB, userId: string, competence: string) {
  await requireActiveUser(c, userId);
  const mes = competenceSchema.parse(competence);
  const db = c as unknown as any;
  const [resellers, invoices, plans, installments, chips, manualCharges, projection] = await Promise.all([
    todasAsLinhas(db, "resellers", "id,name,trade_name,legal_name,active"),
    todasAsLinhas(db, "reseller_invoices", "id,reseller_id,competence,status,total_cents,paid_cents,due_date",
      (q) => q.eq("competence", mes)),
    todasAsLinhas(db, "reseller_installment_plans", "id,reseller_id,kind,description,total_cents,created_at"),
    todasAsLinhas(db, "reseller_installments", "id,plan_id,amount_cents,paid_cents,due_date",
      q=>q.gte("due_date", mes+"-01").lte("due_date",monthEnd(mes))),
    todasAsLinhas(db, "chips", "id,reseller_id,status", (q) => q.not("reseller_id","is",null)),
    todasAsLinhas(db, "reseller_manual_charges", "id,reseller_id,competence,status,total_cents,paid_cents,due_date", (q)=>q.eq("competence",mes)),
    c.rpc("reseller_finance_projection" as never,{p_month:mes} as never),
  ]);
  if (projection.error) throw new Error(projection.error.message);
  const projections=z.record(z.string(),z.object({
    forecast:z.number(), margin:z.number().nullable(), missing:z.number(),
    source:z.enum(["estimate","archive","legacy","cancelled"])
  })).parse(projection.data);
  const today=todayBR();
  const planOwners = new Map(plans.map((p) => [p.id,p.reseller_id]));
  const cards = resellers.map((r) => {
    const fatur = invoices.filter((i) => i.reseller_id === r.id && i.status !== "cancelada");
    const parcelas = installments.filter((i) => planOwners.get(i.plan_id) === r.id);
    const linhas = chips.filter((i) => i.reseller_id === r.id);
    const avulsas = manualCharges.filter(i=>i.reseller_id===r.id && i.status!=="cancelada");
    const a=chargeBalance(fatur,today);
    const b=chargeBalance(parcelas,today);
    const m=chargeBalance(avulsas,today);
    const pago=a.paid+b.paid+m.paid;
    const receber=a.total+b.total+m.total-pago;
    const vencidas=a.lateCount+b.lateCount+m.lateCount;
    const projectionRow=projections[r.id];
    return {
      forecast:projectionRow?.forecast ?? 0,
      margin:projectionRow?.margin ?? null,
      source:projectionRow?.source ?? null,
      missing:projectionRow?.missing ?? 0,
      overdue:a.overdue+b.overdue+m.overdue,
      id:r.id as string, nome:(r.trade_name||r.legal_name||r.name) as string, active:Boolean(r.active),
      faturas:fatur.length, parcelas:parcelas.length, cobrancas_manuais:avulsas.length,
      faturas_total_cents:a.total, faturas_pagas_cents:a.paid,
      carne_total_cents:b.total, carne_pago_cents:b.paid,
      manual_total_cents:m.total,manual_pago_cents:m.paid,
      pago_cents:pago, receber_cents:receber,
      status_pagamento: fatur.length+parcelas.length+avulsas.length===0 ? "sem_cobranca" : receber===0 ? "pago" : vencidas>0 ? "vencido" : "em_aberto",
      vencidas,
      linhas: {
        total:linhas.length,
        ativas:linhas.filter(c=>c.status==="ativo").length,
        aguardando:linhas.filter(c=>c.status==="aguardando_ativacao").length,
        em_cancelamento:linhas.filter(c=>c.status==="em_cancelamento").length,
        canceladas:linhas.filter(c=>c.status==="cancelado").length,
        reativacao:linhas.filter(c=>c.status==="reativacao_solicitada").length,
        inativas:linhas.filter(c=>c.status==="inativo").length,
        descartadas:linhas.filter(c=>c.status==="descartado").length,
      },
    };
  }).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
  return {
    competence:mes,
    forecast:cards.reduce((s,r)=>s+r.forecast,0),
    overdue:cards.reduce((s,r)=>s+r.overdue,0),
    total_resellers:cards.length,
    active_resellers:cards.filter(r=>r.active).length,
    with_bills:cards.filter(r=>r.status_pagamento!=="sem_cobranca").length,
    paid_resellers:cards.filter(r=>r.status_pagamento==="pago").length,
    unpaid_resellers:cards.filter(r=>r.status_pagamento==="em_aberto"||r.status_pagamento==="vencido").length,
    without_bills:cards.filter(r=>r.status_pagamento==="sem_cobranca").length,
    paid_cents:cards.reduce((s,r)=>s+r.pago_cents,0),
    receivable_cents:cards.reduce((s,r)=>s+r.receber_cents,0),
    invoices_paid_cents:cards.reduce((s,r)=>s+r.faturas_pagas_cents,0),
    invoices_receivable_cents:cards.reduce((s,r)=>s+r.faturas_total_cents-r.faturas_pagas_cents,0),
    manual_paid_cents:cards.reduce((s,r)=>s+r.manual_pago_cents,0),
    manual_receivable_cents:cards.reduce((s,r)=>s+r.manual_total_cents-r.manual_pago_cents,0),
    installments_paid_cents:cards.reduce((s,r)=>s+r.carne_pago_cents,0),
    installments_receivable_cents:cards.reduce((s,r)=>s+r.carne_total_cents-r.carne_pago_cents,0),
    lines: {
      total:cards.reduce((s,r)=>s+r.linhas.total,0),
      ativas:cards.reduce((s,r)=>s+r.linhas.ativas,0),
      em_cancelamento:cards.reduce((s,r)=>s+r.linhas.em_cancelamento,0),
      canceladas:cards.reduce((s,r)=>s+r.linhas.canceladas,0),
      reativacao:cards.reduce((s,r)=>s+r.linhas.reativacao,0),
      aguardando:cards.reduce((s,r)=>s+r.linhas.aguardando,0),
    },
    rows:cards,
  };
}

export async function listarCarnes(c: DB,u: string, resellerId: string) {
  await requireActiveUser(c,u);
  const reseller=id.parse(resellerId);
  const db=c as unknown as any;
  const plans=await todasAsLinhas(db,"reseller_installment_plans",
    "id,reseller_id,kind,description,notes,cadence,installments_count,total_cents,first_due_date,created_at",
    q=>q.eq("reseller_id",reseller));
  const ids=plans.map(p=>p.id);
  const parcels=ids.length?await todasAsLinhas(db,"reseller_installments",
    "id,plan_id,installment_no,due_date,amount_cents,paid_cents,paid_at",q=>q.in("plan_id",ids)):[];
  return plans.map(p=>({
    ...p,
    installments:parcels.filter(x=>x.plan_id===p.id).sort((a,b)=>a.installment_no-b.installment_no),
  })).sort((a,b)=>b.created_at.localeCompare(a.created_at));
}


export async function criarCarne(c:DB,u:string,raw:z.input<typeof novoCarneSchema>){
  await requireActiveUser(c,u);
  const d=novoCarneSchema.parse(raw);
  if(d.total_cents<d.installments_count)throw new Error("O total deve ser suficiente para todas as parcelas.");
  const r=await c.rpc("create_reseller_installment_plan" as never,{
    p_reseller:d.reseller,p_kind:d.kind,p_description:d.description,p_notes:d.notes,
    p_cadence:d.cadence,p_total_cents:d.total_cents,p_count:d.installments_count,p_first_due:d.first_due_date,
  } as never);
  if(r.error)throw new Error(r.error.message);
  return {id:r.data as string};
}
export async function pagarParcela(c:DB,u:string,raw:z.input<typeof pagarParcelaSchema>){
  await requireActiveUser(c,u);
  const d=pagarParcelaSchema.parse(raw);
  const r=await c.rpc("register_reseller_installment_payment" as never,{
    p_installment:d.installment,p_amount_cents:d.amount_cents,
  } as never);
  if(r.error)throw new Error(r.error.message);
  return r.data;
}
