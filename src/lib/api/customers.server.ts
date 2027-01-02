import { summaries } from "./customer-summary.server";
import { addDays, format, parseISO } from "date-fns";
import { ALERT_DAYS, todayBR } from "@/lib/chip-rules";
import { parseMoney } from "@/lib/money";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  holderChangeSchema,
  normalizeLineSearch,
  customerSchema,
  customerFilter,
  assignmentSchema,
  customerList,
} from "@/lib/customer-rules";
import { chipListSchema, chipRowSchema } from "@/lib/chip-rules";
import { z as zod } from "zod";
import { requireActiveUser } from "./suppliers.server";
import { fail } from "./chips.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;
export function operationError(e: { code: string; message: string; details?: string | null }): never {
  // Mesmo tradutor dos chips: a mensagem do banco vai para a tela, em portugues.
  return fail(e);
}
export async function customers(c: DB, u: string, raw: z.input<typeof customerFilter>) {
  await requireActiveUser(c, u);
  const filter=customerFilter.parse(raw);
  const r = await c.rpc(filter.board ? "customer_board" as never : "list_customers", { p_filter: filter });
  if (r.error) operationError(r.error);
  const page = customerList.parse(r.data);
  const totals = await summaries(c, page.rows.map(row => row.id));
  return {...page, rows: page.rows.map(row => ({...row, summary: totals[row.id]}))};
}
export async function saveCustomer(c: DB, u: string, raw: z.input<typeof customerSchema>) {
  await requireActiveUser(c, u);
  const r = await c.rpc("save_customer", { p_data: customerSchema.parse(raw) });
  if (r.error) operationError(r.error);
  return { id: r.data };
}
export async function customerActive(
  c: DB,
  u: string,
  d: { id: string; revision: number; active: boolean; reason?:string|undefined; balance?:string|undefined; reviewed?: Record<string, number>|undefined },
) {
  await requireActiveUser(c, u);
  const r = !d.active && d.reason ? await c.rpc("stop_customer" as never,{p_id:d.id,p_revision:d.revision,p_lines:d.reviewed??{},p_reason:d.reason,p_balance:d.balance} as never) : !d.active ? await c.rpc("deactivate_reviewed_customer",{p_id:d.id,p_revision:d.revision,p_lines:d.reviewed??{}}) : await c.rpc("customer_active", {
    p_id: d.id,
    p_revision: d.revision,
    p_active: d.active,
  });
  if (r.error) operationError(r.error);
  return { ok: true };
}
export async function assignChip(c: DB, u: string, raw: z.input<typeof assignmentSchema>) {
  await requireActiveUser(c, u);
  const d = assignmentSchema.parse(raw);
  const sale = parseMoney(d.sale);
  const args = {
    p_chip: d.chip,
    p_revision: d.revision,
    p_expected_customer: d.expected as never,
    p_customer: d.customer as never,
    p_model: d.model,
    p_plate: d.plate,
    p_confirm: d.confirm,
    ...(d.imei != null ? { p_imei: d.imei } : {}),
    ...(typeof sale === "number" ? { p_sale_cents: sale } : {}),
  };
  const plan = d.plan && {
    p_mode: d.plan.mode, p_months: d.plan.months, p_start: d.plan.start, p_due: d.plan.due,
  };
  const info = d.installation;
  const r = info ? await c.rpc("assign_with_installation", {
    ...args, ...plan,
    ...(info.trackerModel && { p_tracker_model: info.trackerModel }),
    ...(info.technician && { p_technician: info.technician }),
    ...(info.date && { p_installation_date: info.date }),
  }) : plan ? await c.rpc("assign_service_plan", { ...args, ...plan }) : await c.rpc("assign_chip",args);
  if (r.error) operationError(r.error);
  return { ok: true };
}
export async function customerDetails(c: DB, u: string, id: string, page: number) {
  await requireActiveUser(c, u);
  const h = await c
    .from("customer_history")
    .select("*", { count: "exact" })
    .eq("customer_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 25, page * 25 + 24);
  if (h.error) operationError(h.error);
  return { history: h.data ?? [], totalHistory: h.count ?? 0 };
}
export async function assignmentSearch(c: DB, u: string, q: string, page: number) {
  await requireActiveUser(c, u);
  const r = await c.rpc("list_chips", { p_filter: { q: normalizeLineSearch(q), page, assignment_search: true } });
  if (r.error) operationError(r.error);
  const result = chipListSchema
    .extend({
      rows: zod.array(
        chipRowSchema.extend({
          client_id: zod.string().nullable(),
          vehicle_model: zod.string().nullable(),
          vehicle_plate: zod.string().nullable(),
        }),
      ),
    })
    .parse(r.data);
  const ids = result.rows.filter(l=>l.client_id).map(l=>l.id);
  if(!ids.length) return result;
  const plans=await c.from("chips").select("id,tracker_model,installation_date,installation_technician,tracker_mode,plan_months,plan_start,plan_due,plan_cents").in("id",ids);
  if(plans.error) operationError(plans.error);
  return {...result,rows:result.rows.map(l=>({...l,...plans.data?.find(p=>p.id===l.id)}))};
}

export async function changeHolder(c: DB,u:string,raw:z.input<typeof holderChangeSchema>){await requireActiveUser(c,u);const d=holderChangeSchema.parse(raw);const r=await c.rpc("change_chip_holder" as never,{p_chip:d.chip,p_revision:d.revision,p_expected_customer:d.expected,p_customer:d.customer,p_reason:d.reason??null} as never);if(r.error)operationError(r.error);return {ok:true};}
export async function linkedLines(c: DB, u: string, id: string, page: number, chipId?:string) {
  await requireActiveUser(c, u);
  // O limite da relação é aplicado por chip, sem uma chamada extra por linha.
  const query = c.from("chips")
    .select("id,revision,client_id,reseller_id,carriers(name),msisdn,iccid,status,notes,cancellation_effective_at,sale_cents,tracker_model,installation_date,installation_technician,tracker_mode,plan_months,plan_cents,plan_start,plan_due,cost_cents,vehicle_model,vehicle_plate,imei,purchase_date,activation_date,chip_history(created_at)", {count:"exact"})
    .eq("client_id", id)
    .in("chip_history.action", ["chip_vinculado", "chip_transferido"])
    .order("created_at", { referencedTable: "chip_history", ascending: false })
    .order("id", { referencedTable: "chip_history", ascending: false })
    .limit(1, { referencedTable: "chip_history" })
    .order("iccid").order("id").range(page * 25, page * 25 + 24);
  const result=await (chipId?query.eq("id",chipId):query);
  if (result.error) operationError(result.error);
  const rows = (result.data ?? []).map(({chip_history, ...chip}) => ({
    ...chip, linked_at: chip_history[0]?.created_at ?? null,
  }));
  const total = result.count ?? 0;
  return { rows, total };
}

export async function customerMonthlyTotal(c: DB, u: string, id: string) {
  await requireActiveUser(c, u);
  let total = 0;
  let cursor: string | undefined;
  while (true) {
    const query = c.from("chips").select("id,sale_cents").eq("client_id", id)
      .eq("status", "ativo").is("reseller_id", null).order("id").limit(1000);
    if (cursor) query.gt("id", cursor);
    const { data, error } = await query;
    if (error) operationError(error);
    if (!data?.length) return total;
    for (const line of data) total += line.sale_cents ?? 0;
    cursor = data[data.length - 1]!.id;
  }
}


export async function customerIdentity(c:DB,u:string,id:string){await requireActiveUser(c,u);const r=await c.from("customers").select("id,name,document,active,email").eq("id",id).single();if(r.error)operationError(r.error);return {...r.data, summary:(await summaries(c,[id]))[id]};}

export async function availableStock(
  c: DB,
  u: string,
  filter: { supplier: string; carrier: string | null; q: string; page: number; status?: "ativo" | "aguardando_ativacao" | "urgente" | undefined },
) {
  await requireActiveUser(c, u);
  const { supplier, carrier, q, page } = filter;
  let query = c
    .from("chips")
    .select(
      "id,revision,client_id,msisdn,iccid,status,sale_cents,tracker_model,installation_date,installation_technician,tracker_mode,plan_months,plan_cents,plan_start,plan_due,vehicle_model,vehicle_plate,imei,cost_cents,activation_deadline,activation_deadline_override",
      { count: "exact" },
    )
    .eq("supplier_id", supplier)
    .is("client_id", null)
    .is("reseller_id", null)
    .in("status", ["ativo", "aguardando_ativacao"]);
  if (carrier) query = query.eq("carrier_id", carrier);
  if (filter.status === "urgente") {
    const limit = format(addDays(parseISO(todayBR()), ALERT_DAYS), "yyyy-MM-dd");
    query = query.eq("status", "aguardando_ativacao").or(
      `activation_deadline_override.lte.${limit},and(activation_deadline_override.is.null,activation_deadline.lte.${limit})`
    );
  } else if (filter.status) query = query.eq("status", filter.status);
  query = filter.status === "ativo"
    ? query.order("cost_cents", { ascending: false, nullsFirst: false })
    : query.order("activation_deadline", { ascending: true, nullsFirst: false });
  if (q) query = query.or(`msisdn.ilike.*${q}*,iccid.ilike.*${q}*,imei.ilike.*${q}*`);
  const r = await query
    .order("iccid")
    .order("id")
    .range(page * 10, page * 10 + 9);
  if (r.error) operationError(r.error);
  return { rows: r.data ?? [], total: r.count ?? 0 };
}
export async function chipOwner(c: DB, u: string, id: string) {
  await requireActiveUser(c, u);
  const r = await c.from("chips").select("client_id,reseller_id").eq("id", id).single();
  if (r.error) operationError(r.error);
  return r.data;
}

export async function cancelCustomerLine(c: DB,u:string,d:{chip:string;customer:string;revision:number;reason:string}) {
  await requireActiveUser(c,u);
  const r=await c.rpc("cancel_customer_line",{
    p_chip:d.chip,p_customer:d.customer,p_revision:d.revision,p_reason:d.reason,
  });
  if(r.error) operationError(r.error);
  return {ok:true};
}
