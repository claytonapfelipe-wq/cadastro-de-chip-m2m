import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AppError } from "./core.server";

type DB = SupabaseClient<Database>;

function fail(e: { code?: string; message?: string }): never {
  console.error("[tarefas]", e.code, e.message?.slice(0, 300));
  throw new AppError(e.message || "Não foi possível concluir a operação.");
}

export async function myTasks(caller: DB, filtro: { situacao?: string }) {
  const { data, error } = await caller.rpc("my_tasks" as never, {
    p_filter: { situacao: filtro.situacao ?? "abertas" },
  } as never);
  if (error) fail(error);
  return data as unknown as {
    rows: {
      id: string;
      title: string;
      detail: string | null;
      kind: string;
      status: string;
      due_date: string;
      chip_id: string | null;
      done_note: string | null;
      assigned_name: string | null;
      assigned_to: string | null;
      claimed_by: string | null;
      claimed_name: string | null;
      claimed_by_me: boolean;
      done_by: string | null;
      done_by_name: string | null;
      done_at: string | null;
      iccid: string | null;
      msisdn: string | null;
      carrier_name: string | null;
    }[];
    counts: {
      pendentes: number;
      atrasadas: number;
      hoje: number;
      comigo: number;
      sem_dono: number;
      concluidas_hoje: number;
    };
    is_admin: boolean;
  };
}

export async function saveTask(caller: DB, payload: Record<string, unknown>) {
  const { data, error } = await caller.rpc("save_task" as never, { p_payload: payload } as never);
  if (error) fail(error);
  return data as unknown as string;
}

export async function setTaskStatus(
  caller: DB,
  userId: string,
  id: string,
  status: "concluida" | "pendente",
  note?: string,
) {
  const { error } = await caller.rpc("set_task_status" as never, {
    p_id: id,
    p_status: status,
    p_note: note ?? null,
    // sem o ator, a função cai no auth.uid(); o servidor não tem esse contexto
    p_actor: userId,
  } as never);
  if (error) fail(error);
}

/** Gera as tarefas do dia a partir das linhas em cancelamento/reativação/ativação. */
export async function syncDailyTasks(caller: DB, userId: string) {
  const { data, error } = await caller.rpc("sync_daily_tasks" as never, {
    p_actor: userId,
  } as never);
  if (error) fail(error);
  return data as unknown as { criadas: number; erro?: string };
}

/** Quantas tarefas abertas o usuário tem — usado no sino do topo. */
export async function taskBadge(caller: DB) {
  const { data, error } = await caller.rpc("my_tasks" as never, {
    p_filter: { situacao: "abertas" },
  } as never);
  if (error) fail(error);
  const r = data as unknown as {
    counts: { pendentes: number; atrasadas: number; sem_dono: number; comigo: number };
  };
  return r.counts;
}


/** Assume a pendência para si (sem concluir). Qualquer colaborador pode. */
export async function claimTask(caller: DB, userId: string, id: string) {
  const { data, error } = await caller.rpc("claim_task" as never, {
    p_id: id,
    p_actor: userId,
  } as never);
  if (error) fail(error);
  return data as unknown as { anterior: string | null };
}

export async function releaseTask(caller: DB, userId: string, id: string) {
  const { error } = await caller.rpc("release_task" as never, {
    p_id: id,
    p_actor: userId,
  } as never);
  if (error) fail(error);
}
