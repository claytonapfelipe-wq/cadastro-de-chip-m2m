import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  chipSaveSchema,
  chipActionSchema,
  chipFilterSchema,
  chipListSchema,
} from "@/lib/chip-rules";
import { requireActiveUser, listSuppliers } from "./suppliers.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;

function fail(e: { code: string; message: string }): never {
  if (e.code === "42501") throw new AppError("Acesso restrito a usuários ativos.");
  if (["22023", "23505", "40001", "P0002"].includes(e.code)) throw new AppError(e.message);
  console.error("[chips]", e.code);
  throw new AppError("Não foi possível concluir a operação de chip.");
}
export async function listChips(caller: DB, userId: string, raw: z.input<typeof chipFilterSchema>) {
  await requireActiveUser(caller, userId);
  const filter = chipFilterSchema.parse(raw);
  const r = await caller.rpc("list_chips", { p_filter: filter });
  if (r.error) fail(r.error);
  const result = chipListSchema.parse(r.data);
  const ids = [...new Set(result.rows.flatMap(row => row.client_id ? [row.client_id] : []))];
  const names = new Map<string, string>();
  if (ids.length) {
    const customers = await caller.from("customers").select("id,name").in("id", ids);
    if (customers.error) fail(customers.error);
    for (const customer of customers.data ?? []) names.set(customer.id, customer.name);
  }
  return { ...result, rows: result.rows.map(row => ({
    ...row, client_name: row.client_id ? names.get(row.client_id) ?? null : null,
  })) };
}
export async function chipOptions(caller: DB, userId: string) {
  const { suppliers, carriers } = await listSuppliers(caller, userId);
  return {
    suppliers: suppliers.map((s) => ({
      id: s.id,
      company_name: s.company_name,
      active: s.active,
      carrier_ids: s.carrier_ids,
    })),
    carriers,
  };
}
export async function saveChip(caller: DB, userId: string, raw: z.input<typeof chipSaveSchema>) {
  await requireActiveUser(caller, userId);
  const { form, duplicateIds, holder } = chipSaveSchema.parse(raw);
  const r = holder ? await caller.rpc("save_chip_with_holder" as never, {p_data:form,p_duplicate_ids:duplicateIds,p_expected:holder.expected,p_customer:holder.customer,p_reason:holder.reason??null} as never) : await caller.rpc("save_chip", { p_data: form, p_duplicate_ids: duplicateIds });
  if (r.error?.code === "P0001") {
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(r.error.details);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) ids = parsed;
    } catch {
      /* handled as an error below */
    }
    if (ids.length) return { ok: false as const, duplicateIds: ids, message: r.error.message };
  }
  if (r.error) fail(r.error);
  return { ok: true as const, id: r.data as string };
}
export async function actOnChip(caller: DB, userId: string, raw: z.input<typeof chipActionSchema>) {
  await requireActiveUser(caller, userId);
  const d = chipActionSchema.parse(raw);
  const r = await caller.rpc("chip_action", {
    p_id: d.id,
    p_revision: d.revision,
    p_action: d.action,
    p_activation_date: (d.activation_date ?? null) as never,
  });
  if (r.error) fail(r.error);
  return { id: r.data };
}
export async function chipHistory(caller: DB, userId: string, id: string, page: number) {
  await requireActiveUser(caller, userId);
  const r = await caller
    .from("chip_history")
    .select("*", { count: "exact" })
    .eq("chip_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 25, page * 25 + 24);
  if (r.error) fail(r.error);
  return { entries: r.data ?? [], total: r.count ?? 0, pageSize: 25 };
}

/** Totais globais, sem depender da página atual; respeita a política de leitura existente. */
export async function stockSummary(caller: DB, userId: string) {
  await requireActiveUser(caller,userId);
  const results=await Promise.all([
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","aguardando_ativacao").is("client_id",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","aguardando_ativacao").not("client_id","is",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","ativo").not("client_id","is",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","ativo").is("client_id",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","em_cancelamento"),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","cancelado"),
  ]);
  for(const r of results) if(r.error) fail(r.error);
  return {available:results[0]!.count??0,reserved:results[1]!.count??0,linked:results[2]!.count??0,unlinked:results[3]!.count??0,canceling:results[4]!.count??0,canceled:results[5]!.count??0};
}
