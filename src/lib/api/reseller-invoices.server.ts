import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  invoiceDetailSchema,
  invoiceRowSchema,
  resellerCycleSchema,
  generateInvoiceSchema,
  closeCompetenceSchema,
  markPaidSchema,
} from "@/lib/reseller-contracts";
import { requireActiveUser } from "./suppliers.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;
type UntypedDB = SupabaseClient;

function fail(e: { code: string; message: string }): never {
  if (e.code === "42501") throw new AppError("Acesso restrito a usuários ativos.");
  if (["22023", "23505", "40001", "P0002"].includes(e.code)) throw new AppError(e.message);
  console.error("[invoices]", e.code);
  throw new AppError("Não foi possível concluir a operação de fatura.");
}

export async function resellerCycle(c: DB, u: string, competence: string) {
  await requireActiveUser(c, u);
  const r = await c.rpc("reseller_cycle" as never, { p_competence: competence } as never);
  if (r.error) fail(r.error);
  return resellerCycleSchema.parse(r.data);
}

export async function generateInvoice(c: DB, u: string, raw: z.input<typeof generateInvoiceSchema>) {
  await requireActiveUser(c, u);
  const d = generateInvoiceSchema.parse(raw);
  const r = await c.rpc("generate_reseller_invoice" as never, {
    p_reseller: d.reseller,
    p_competence: d.competence,
    p_notes: d.notes,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, id: r.data as string };
}

export async function closeCompetence(c: DB, u: string, raw: z.input<typeof closeCompetenceSchema>) {
  await requireActiveUser(c, u);
  const d = closeCompetenceSchema.parse(raw);
  const r = await c.rpc("confirm_reseller_batch" as never, {
    p_expected: d.expected,
    p_competence: d.competence,
  } as never);
  if (r.error) fail(r.error);
  return r.data as {
    competence: string;
    generated: number;
    skipped_paid: number;
    preserved: number;
    pending: { name:string; reason:string }[];
    total_cents: number;
    due_date: string;
  };
}

export async function markInvoicePaid(c: DB, u: string, raw: z.input<typeof markPaidSchema>) {
  await requireActiveUser(c, u);
  const d = markPaidSchema.parse(raw);
  const r = await c.rpc("mark_reseller_invoice_paid" as never, {
    p_invoice: d.invoice,
    p_paid_cents: d.paid_cents,
    p_notes: d.notes,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const };
}

export async function invoiceDetail(c: DB, u: string, invoice: string) {
  await requireActiveUser(c, u);
  const r = await c.rpc("reseller_invoice_detail" as never, { p_invoice: invoice } as never);
  if (r.error) fail(r.error);
  return invoiceDetailSchema.parse(r.data);
}

/** Faturas de uma competência, com o nome do revendedor. */
export async function invoiceList(c: DB, u: string, competence: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("reseller_invoices")
    .select("id,reseller_id,competence,total_cents,due_date,status,paid_at,paid_cents")
    .eq("competence", competence)
    .order("due_date");
  if (r.error) fail(r.error);
  return invoiceRowSchema.array().parse(r.data ?? []);
}

/** Faturas de um revendedor, para o histórico na ficha. */
export async function resellerInvoices(c: DB, u: string, reseller: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;
  const r = await db
    .from("reseller_invoices")
    .select("id,reseller_id,competence,total_cents,due_date,status,paid_at,paid_cents")
    .eq("reseller_id", reseller)
    .order("competence", { ascending: false })
    .limit(24);
  if (r.error) fail(r.error);
  return invoiceRowSchema.array().parse(r.data ?? []);
}
