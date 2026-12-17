import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  resellerListSchema,
  resellerCountSchema,
  previewResellerCountSchema,
  saveResellerSchema,
} from "@/lib/reseller-contracts";
import { requireActiveUser } from "./suppliers.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;

function fail(e: { code: string; message: string }): never {
  if (e.code === "42501") throw new AppError("Acesso restrito a usuários ativos.");
  if (["22023", "23505", "40001", "P0002"].includes(e.code)) throw new AppError(e.message);
  console.error("[resellers]", e.code);
  throw new AppError("Não foi possível concluir a operação de revendedor.");
}

/**
 * As tabelas de revendedores foram criadas depois dos tipos gerados do banco,
 * então a leitura sai pelo cliente sem tipos (mesmo padrão de
 * chip-import-preview.client.ts) e o resultado é validado pelo zod abaixo.
 */
type UntypedDB = SupabaseClient;

/** Lista os revendedores com a última contagem de veículos de cada um. */
export async function listResellers(c: DB, u: string) {
  await requireActiveUser(c, u);
  const db = c as unknown as UntypedDB;

  const r = await db
    .from("resellers")
    .select(
      "id,name,legal_name,trade_name,document,contact_name,phone,email,notes,active,band_cents,pricing_mode,vehicle_unit_cents,minimum_cents,chip_unit_cents,base_vehicles,fine_percent,interest_percent_month,revision",
      { count: "exact" },
    )
    .order("name");
  // (a ordenação alfabética final é feita abaixo, em JS, porque a lista mostra
  //  o nome fantasia — e "Á" precisa vir junto de "A")
  if (r.error) fail(r.error);

  const counts = await db
    .from("reseller_vehicle_counts")
    .select("reseller_id,competence,vehicles,calculated_cents")
    .order("competence", { ascending: false });
  if (counts.error) fail(counts.error);

  const ultima = new Map<string, { competence: string; vehicles: number; calculated_cents: number }>();
  for (const row of counts.data ?? []) {
    if (!ultima.has(row.reseller_id)) {
      ultima.set(row.reseller_id, {
        competence: row.competence,
        vehicles: row.vehicles,
        calculated_cents: row.calculated_cents,
      });
    }
  }

  // Ordem alfabética pelo nome que aparece na tela (fantasia, senão razão
  // social), ignorando acento — "Água" fica junto de "Agua", não no fim.
  const chave = (row: { trade_name?: string | null; legal_name?: string | null; name?: string | null }) =>
    (row.trade_name || row.legal_name || row.name || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR")
      .trim();

  const rows = (r.data ?? [])
    .map((row) => ({ ...row, last_count: ultima.get(row.id) ?? null }))
    .sort((a, b) => chave(a).localeCompare(chave(b), "pt-BR"));

  return resellerListSchema.parse({ rows, total: r.count ?? 0 });
}

export async function saveReseller(c: DB, u: string, raw: z.input<typeof saveResellerSchema>) {
  await requireActiveUser(c, u);
  const d = saveResellerSchema.parse(raw);
  const r = await c.rpc("save_reseller" as never, {
    p_id: d.id,
    p_revision: d.revision,
    p_data: d.data,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, id: r.data as string };
}

/** Confere o valor antes de gravar; nada é salvo. */
export async function previewResellerCount(
  c: DB,
  u: string,
  raw: z.input<typeof previewResellerCountSchema>,
) {
  await requireActiveUser(c, u);
  const d = previewResellerCountSchema.parse(raw);
  const r = await c.rpc("preview_reseller_count" as never, {
    p_reseller: d.reseller,
    p_vehicles: d.vehicles,
    p_chip_count: d.chip_count,
  } as never);
  if (r.error) fail(r.error);
  return r.data as {
    vehicles: number;
    vehicles_subtotal_cents: number;
    minimum_applied: boolean;
    charges_cents: number;
    chips_cents: number;
    total_cents: number;
    pricing_mode: "faixas" | "unitario";
    vehicle_unit_cents: number;
  };
}

/** Lança a contagem do mês e grava o valor calculado. */
export async function saveResellerCount(
  c: DB,
  u: string,
  raw: z.input<typeof resellerCountSchema>,
) {
  await requireActiveUser(c, u);
  const d = resellerCountSchema.parse(raw);
  const r = await c.rpc("save_reseller_count" as never, {
    p_reseller: d.reseller,
    p_competence: d.competence,
    p_vehicles: d.vehicles,
    p_chip_count: d.chip_count,
    p_notes: d.notes,
  } as never);
  if (r.error) fail(r.error);
  return { ok: true as const, totalCents: r.data as number };
}
