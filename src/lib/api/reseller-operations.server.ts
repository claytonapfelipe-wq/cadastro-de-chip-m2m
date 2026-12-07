import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  resellerDashboardSchema,
  resellerDetailSchema,
  movementSchema,
  setChipsSchema,
  saveChargesSchema,
  detailSchema,
} from "@/lib/reseller-contracts";
import { requireActiveUser } from "./suppliers.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;
/** Tabelas e funções criadas depois dos tipos gerados: leitura validada pelo zod. */
type UntypedDB = SupabaseClient;

function fail(e: { code: string; message: string }): never {
  if (e.code === "42501") throw new AppError("Acesso restrito a usuários ativos.");
  if (["22023", "23505", "40001", "P0002"].includes(e.code)) throw new AppError(e.message);
  console.error("[resellers]", e.code);
  throw new AppError("Não foi possível concluir a operação de revendedor.");
}

export async function resellerDashboard(c: DB, u: string) {
  await requireActiveUser(c, u);
  const r = await c.rpc("reseller_dashboard" as never, {} as never);
  if (r.error) fail(r.error);
  return resellerDashboardSchema.parse(r.data);
}

export async function resellerDetail(c: DB, u: string, raw: z.input<typeof detailSchema>) {
  await requireActiveUser(c, u);
  const d = detailSchema.parse(raw);
  const r = await c.rpc("reseller_detail" as never, {
    p_reseller: d.reseller,
    p_competence: d.competence ?? null,
  } as never);
  if (r.error) fail(r.error);
  return resellerDetailSchema.parse(r.data);
}

export async function addResellerMovement(c: DB, u: string, raw: z.input<typeof movementSchema>) {
  await requireActiveUser(c, u);
  const d = movementSchema.parse(raw);
  const r = await c.rpc("add_reseller_movement" as never, {
    p_reseller: d.reseller,
    p_competence: d.competence,
    p_kind: d.kind,
    p_quantity: d.quantity,
    p_reason: d.reason,
    p_notes: d.notes,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, vehicles: r.data as number };
}

export async function setResellerChips(c: DB, u: string, raw: z.input<typeof setChipsSchema>) {
  await requireActiveUser(c, u);
  const d = setChipsSchema.parse(raw);
  const r = await c.rpc("set_reseller_chips" as never, {
    p_reseller: d.reseller,
    p_chips: d.chips,
    p_vinculo: d.vinculo,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, updated: r.data as number };
}

export async function saveResellerCharges(c: DB, u: string, raw: z.input<typeof saveChargesSchema>) {
  await requireActiveUser(c, u);
  const d = saveChargesSchema.parse(raw);
  const r = await c.rpc("save_reseller_charges" as never, {
    p_reseller: d.reseller,
    p_items: d.items,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, saved: r.data as number };
}

/** Chips ainda sem revendedor, para a tela de vínculo. */
export async function availableChips(c: DB, u: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("chips")
    .select("id,iccid,msisdn,status,reseller_id,client_id")
    .order("iccid")
    .limit(1000);
  if (r.error) fail(r.error);
  return (r.data ?? []) as Array<{
    id: string;
    iccid: string;
    msisdn: string | null;
    status: string;
    reseller_id: string | null;
    client_id: string | null;
  }>;
}

/** Serviços contratados de um revendedor. */
export async function resellerCharges(c: DB, u: string, reseller: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("reseller_charges")
    .select("key,label,kind,quantity,unit_cents,active")
    .eq("reseller_id", reseller);
  if (r.error) fail(r.error);
  return (r.data ?? []) as Array<{
    key: string;
    label: string;
    kind: string;
    quantity: number;
    unit_cents: number;
    active: boolean;
  }>;
}

/** Movimentações recentes de um revendedor. */
export async function resellerMovements(c: DB, u: string, reseller: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("reseller_vehicle_movements")
    .select("id,competence,kind,quantity,reason,notes,created_at")
    .eq("reseller_id", reseller)
    .order("created_at", { ascending: false })
    .limit(100);
  if (r.error) fail(r.error);
  return (r.data ?? []) as Array<{
    id: string;
    competence: string;
    kind: string;
    quantity: number;
    reason: string | null;
    notes: string | null;
    created_at: string;
  }>;
}
