import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import {
  conferenceFilter,
  conferenceSchema,
  conferenceList,
  holidaySchema,
} from "@/lib/conference-rules";
import { requireActiveUser } from "./suppliers.server";
import { requireActiveAdmin } from "./core.server";
import { operationError } from "./customers.server";
import {
  cancellationAttemptList,
  resendCancellationSchema,
} from "@/lib/cancellation-attempts";
type DB = SupabaseClient<Database>;
export async function conferences(c: DB, u: string, raw: z.input<typeof conferenceFilter>) {
  await requireActiveUser(c, u);
  const r = await c.rpc("list_conferences", { p_filter: conferenceFilter.parse(raw) });
  if (r.error) operationError(r.error);
  return conferenceList.parse(r.data);
}
export async function conferenceCheck(c: DB, u: string, raw: z.input<typeof conferenceSchema>) {
  await requireActiveUser(c, u);
  const d = conferenceSchema.parse(raw);
  const r = await c.rpc("conference_check", {
    p_chip: d.chip,
    p_revision: d.revision,
    p_result: d.result,
    p_activation: (d.activation ?? null) as never,
    p_notes: d.notes,
    p_confirm: d.confirm,
  });
  if (r.error) operationError(r.error);
  return { ok: true };
}
export async function holidays(c: DB, u: string, year: number) {
  await requireActiveUser(c, u);
  const [r, cal] = await Promise.all([
    c.rpc("effective_holidays", { y: year }),
    c.from("holiday_calendar").select("revision").eq("id", 1).single(),
  ]);
  if (r.error) operationError(r.error);
  if (cal.error) operationError(cal.error);
  return {
    rows: (r.data ?? []).sort((a, b) => a.day.localeCompare(b.day)),
    calendarRevision: cal.data.revision,
  };
}
export async function saveHoliday(c: DB, u: string, raw: z.input<typeof holidaySchema>) {
  await requireActiveAdmin(c, u);
  const d = holidaySchema.parse(raw);
  const r = await c.rpc("save_holiday", {
    p_day: d.day,
    p_name: d.name,
    p_active: d.active,
    p_revision: d.revision,
    p_calendar_revision: d.calendarRevision,
  });
  if (r.error) operationError(r.error);
  return { ok: true };
}
export async function conferenceHistory(c: DB, u: string, id: string, page: number) {
  await requireActiveUser(c, u);
  const r = await c
    .from("conference_history")
    .select("*", { count: "exact" })
    .eq("chip_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 25, page * 25 + 24);
  if (r.error) operationError(r.error);
  return {
    entries: (r.data ?? []).map((e) => ({
      ...e,
      action:
        e.result === "cancelado"
          ? "chip_cancelado"
          : e.result === "reativar"
            ? "chip_conferencia_reativado"
            : "chip_nao_cancelado",
    })),
    total: r.count ?? 0,
  };
}
export async function listCancellationAttempts(c: DB, u: string, chip: string) {
  await requireActiveUser(c, u);
  const r = await c.rpc("list_cancellation_attempts" as never, { p_chip: chip } as never);
  if (r.error) operationError(r.error);
  return cancellationAttemptList.parse(r.data ?? []);
}

export async function resendCancellation(
  c: DB,
  u: string,
  raw: z.input<typeof resendCancellationSchema>,
) {
  await requireActiveUser(c, u);
  const d = resendCancellationSchema.parse(raw);
  const r = await c.rpc("resend_cancellation" as never, {
    p_chip: d.chip,
    p_revision: d.revision,
    p_notes: d.notes,
  } as never);
  if (r.error) operationError(r.error);
  return { ok: true as const, attemptNumber: r.data as number };
}
