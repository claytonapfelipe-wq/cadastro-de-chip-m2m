import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { changeSchema, advance, snapshot, type Change, type Snapshot } from "@/lib/disputes";
import { requireActiveAdmin, AppError } from "./core.server";
type DB = SupabaseClient<Database>;
const reviewSchema = z.object({
  module: z.literal("faturas"),
  supplier: z.string().uuid(),
  month: z.string(),
  count: z.number(),
  flagged: z.number(),
  total: z.number().optional(),
  actor: z.string().optional(),
});
export async function disputeHistory(db: DB, admin: DB, user: string) {
  await requireActiveAdmin(db, user);
  const roles = await admin.from("user_roles").select("user_id").eq("role", "administrador");
  if (roles.error) throw new AppError("Falha ao carregar administradores.");
  const owners = await admin
    .from("profiles")
    .select("id,full_name")
    .eq("active", true)
    .in(
      "id",
      roles.data.map((r) => r.user_id),
    )
    .order("full_name");
  if (owners.error) throw new AppError("Falha ao carregar responsáveis.");
  const reviews = [];
  const cases = new Map<
    string,
    { id: string; current: Snapshot; history: { at: string; event: Snapshot }[] }
  >();
  let cursor = 0;
  for (;;) {
    const { data, error } = await admin
      .from("audit_log")
      .select("id,entity_type,entity_id,after_data,created_at")
      .or(
        "entity_type.eq.contestacao_fatura,and(action.eq.exportacao_preparada,after_data->>module.eq.faturas)",
      )
      .gt("id", cursor)
      .order("id")
      .limit(500);
    if (error) throw new AppError("Falha ao consultar o histórico.");
    if (!data.length) break;
    for (const row of data) {
      cursor = row.id;
      if (row.entity_type === "contestacao_fatura" && row.entity_id) {
        const event = snapshot.parse(row.after_data);
        const entry = cases.get(row.entity_id) ?? {
          id: row.entity_id,
          current: event,
          history: [],
        };
        entry.history.push({ at: row.created_at, event });
        entry.current = event;
        cases.set(entry.id, entry);
      } else {
        const parsed = reviewSchema.safeParse(row.after_data);
        if (parsed.success) reviews.push({ ...parsed.data, id: row.id, at: row.created_at });
      }
    }
  }
  return {
    viewer: user,
    owners: owners.data,
    reviews: reviews.reverse(),
    cases: [...cases.values()].sort(
      (a, b) =>
        Number(a.current.closed) - Number(b.current.closed) ||
        a.current.due.localeCompare(b.current.due),
    ),
  };
}
export async function saveDispute(db: DB, admin: DB, user: string, raw: Change) {
  await requireActiveAdmin(db, user);
  const change = changeSchema.parse(raw);
  const profile = await admin.from("profiles").select("full_name").eq("id", user).single();
  if (!profile.data) throw new AppError("Responsável indisponível.");
  const actor = profile.data.full_name;
  let next: Snapshot;
  const id = change.kind === "open" ? crypto.randomUUID() : change.id;
  if (change.kind === "open") {
    const { data } = await admin
      .from("audit_log")
      .select("after_data")
      .eq("action", "exportacao_preparada")
      .eq("id", change.review)
      .single();
    const review = reviewSchema.parse(data?.after_data);
    next = snapshot.parse({
      ...change,
      actor,
      supplier: review.supplier,
      month: review.month,
      credit: 0,
      refund: 0,
      closed: false,
      revision: 1,
    });
  } else {
    const { data } = await admin
      .from("audit_log")
      .select("after_data")
      .eq("entity_type", "contestacao_fatura")
      .eq("entity_id", id)
      .order("id", { ascending: false })
      .limit(1)
      .single();
    next = advance(snapshot.parse(data?.after_data), change, actor);
  }
  const ownerId = change.ownerId ?? next.owner?.id ?? user;
  if (ownerId === user) next.owner = { id: user, name: actor };
  else {
    const access = await admin.rpc("is_active_admin", { _user_id: ownerId });
    if (access.error || access.data !== true) throw new AppError("Escolha um administrador ativo.");
    const target = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", ownerId)
      .eq("active", true)
      .single();
    if (!target.data) throw new AppError("Responsável indisponível.");
    next.owner = { id: ownerId, name: target.data.full_name };
  }
  const { error } = await admin.from("audit_log").insert({
    actor_id: user,
    entity_type: "contestacao_fatura",
    entity_id: id,
    action: change.kind === "open" ? "contestacao_aberta" : "contestacao_atualizada",
    after_data: next,
  });
  if (error)
    throw new AppError(
      error.code === "23505"
        ? "Referência já registrada ou histórico alterado. Atualize antes de continuar."
        : "Não foi possível registrar a contestação.",
    );
  return { id };
}
