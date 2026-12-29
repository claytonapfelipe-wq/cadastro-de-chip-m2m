import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  chipBindingOverview,
  resellerLineSchema,
  resellerDashboardSchema,
  resellerDetailSchema,
  confirmedMovementSchema,
  setChipsSchema,
  transferLineSchema,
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
  const r = await c.rpc(
    "reseller_detail" as never,
    {
      p_reseller: d.reseller,
      p_competence: d.competence ?? null,
    } as never,
  );
  if (r.error) fail(r.error);
  return resellerDetailSchema.parse(r.data);
}

export async function addResellerMovement(c: DB, u: string, raw: z.input<typeof confirmedMovementSchema>) {
  await requireActiveUser(c, u);
  const d = confirmedMovementSchema.parse(raw);
  const r = await c.rpc(
    "confirm_reseller_movement" as never,
    {
      p_reseller: d.reseller,
      p_competence: d.competence,
      p_kind: d.kind,
      p_quantity: d.quantity,
      p_expected: d.expected,
      p_reason: d.reason,
      p_notes: d.notes,
    } as never,
  );
  if (r.error) fail(r.error);
  return { ok: true as const, vehicles: r.data as number };
}

export async function setResellerChips(c: DB, u: string, raw: z.input<typeof setChipsSchema>) {
  await requireActiveUser(c, u);
  const d = setChipsSchema.parse(raw);
  const r = await c.rpc(
    "set_reseller_chips" as never,
    {
      p_reseller: d.reseller,
      p_chips: d.chips,
      p_vinculo: d.vinculo,
    } as never,
  );
  if (r.error) fail(r.error);
  return { ok: true as const, updated: r.data as number };
}

export async function saveResellerCharges(
  c: DB,
  u: string,
  raw: z.input<typeof saveChargesSchema>,
) {
  await requireActiveUser(c, u);
  const d = saveChargesSchema.parse(raw);
  const r = await c.rpc(
    "save_reseller_charges" as never,
    {
      p_reseller: d.reseller,
      p_items: d.items,
    } as never,
  );
  if (r.error) fail(r.error);
  return { ok: true as const, saved: r.data as number };
}

/**
 * Chips para a tela de vínculo.
 *
 * Regra do dono: chip vinculado a alguém não fica disponível para outra pessoa.
 * Por isso a lista vem separada em livres e ocupados, e a tela mostra os
 * ocupados com o nome de quem está com eles, sem permitir selecionar.
 */
export async function availableChips(c: DB, u: string) {
  await requireActiveUser(c, u);
  const r = await c.rpc("chip_binding_overview" as never, {} as never);
  if (r.error) fail(r.error);
  return chipBindingOverview.parse(r.data);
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
export async function resellerMovements(c: DB, u: string, reseller: string, competence: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("reseller_vehicle_movements")
    .select("id,competence,kind,quantity,reason,notes,created_at")
    .eq("competence", competence)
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

export async function linkedResellerChips(c: DB, u: string, reseller: string) {
  await requireActiveUser(c, u);
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const result = await (c as unknown as UntypedDB)
      .from("chips")
      .select("id,iccid,msisdn,status,revision,imei,vehicle_plate,vehicle_model")
      .eq("reseller_id", reseller)
      .order("id")
      .range(offset, offset + 499);
    if (result.error) fail(result.error);
    const page = resellerLineSchema.array().parse(result.data);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

export async function transferLine(c:DB,u:string,raw:z.input<typeof transferLineSchema>) {
  await requireActiveUser(c,u);
  const d=transferLineSchema.parse(raw);
  const r=await c.rpc("transfer_reseller_chip" as never,{
    p_chip:d.chip,p_revision:d.revision,p_source:d.source,p_target:d.target,p_rate:d.rate,
  } as never);
  if(r.error) fail(r.error);
  return {ok:true};
}
