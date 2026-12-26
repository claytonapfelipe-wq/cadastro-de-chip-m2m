import { alertasGerenciais } from "@/lib/alertas-gerenciais";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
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
  const tarefas = data as unknown as {
    rows: {
      id: string;
      title: string;
      detail: string | null;
      kind: string;
      status: string;
      due_date: string;
      created_at: string;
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
      /** 'sistema:...' quando é uma pendência que o próprio sistema criou. */
      source_key: string | null;
      personal: boolean;
    }[];
    counts: {
      pendentes: number;
      atrasadas: number;
      hoje: number;
      comigo: number;
      sem_dono: number;
      do_sistema: number;
      concluidas_hoje: number;
    };
    is_admin: boolean;
  };
  return { ...tarefas, gerenciais: alertasGerenciais(tarefas.rows ?? [], tarefas.is_admin) };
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
  const r = await myTasks(caller, { situacao: "abertas" });
  const conferencias = (r.rows ?? []).flatMap(t =>
    t.kind === "conferir_cancelamento" && t.chip_id ? [t.chip_id] : []
  );
  const reativacoes = r.rows.flatMap(t =>
    t.kind === "conferir_reativacao" && t.chip_id ? [t.chip_id] : []
  );
  return { ...r.counts, conferencias, reativacoes, gerenciais: r.gerenciais.length };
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

/* ---------------------------------------------------------------------
 * Tarefas pessoais: lembretes e rotinas de cada colaborador
 * ------------------------------------------------------------------- */

export async function myPersonalTasks(caller: DB, incluirConcluidas = false) {
  const { data, error } = await caller.rpc("my_personal_tasks" as never, {
    p_incluir_concluidas: incluirConcluidas,
  } as never);
  if (error) fail(error);
  return data as unknown as {
    id: string;
    title: string;
    detail: string | null;
    due_date: string;
    status: string;
    repeat_kind: "uma_vez" | "semanal" | "mensal" | null;
    repeat_weekday: number | null;
    repeat_day: number | null;
    remind_time: string | null;
    reminder_interval_minutes: number;
    reminder_limit: number;
    reminders_sent: number;
    personal_revision?: number;
    done_note: string | null;
    atrasada: boolean;
  }[];
}

export async function createPersonalTask(
  caller: DB,
  payload: {
    title: string;
    detail?: string | undefined;
    due_date?: string | undefined;
    repeat?: "uma_vez" | "semanal" | "mensal" | undefined;
    weekday?: number | undefined;
    month_day?: number | undefined;
    remind_time?: string | undefined;
    reminder_interval_minutes?: number | undefined;
    reminder_limit?: number | undefined;
  },
) {
  const { data, error } = await caller.rpc("create_personal_task" as never, {
    p_payload: payload,
  } as never);
  if (error) fail(error);
  return data as unknown as string;
}

export async function updatePersonalTask(
  caller: DB,
  id: string,
  payload: Omit<import("zod").z.output<typeof import("./tasks.functions").personalTaskEditSchema>, "id">,
) {
  const { error } = await caller.rpc("update_personal_task" as never, {
    p_id: id,
    p_payload: payload,
  } as never);
  if (error) fail(error);
}

export type PersonalTaskHistoryEntry = {
  id: string; action: string; actor_name: string; created_at: string; reason: string | null;
  before_data: Record<string, Json> | null; after_data: Record<string, Json>;
};

export async function personalTaskHistory(caller: DB, id: string) {
  const { data, error } = await caller.rpc("personal_task_history_list" as never, { p_id: id } as never);
  if (error) fail(error);
  return data as unknown as PersonalTaskHistoryEntry[];
}

export async function deletePersonalTask(caller: DB, id: string) {
  const { error } = await caller.rpc("delete_personal_task" as never, {
    p_id: id,
  } as never);
  if (error) fail(error);
}

/** Como está o dia de hoje: expediente, feriado, se pode gerar tarefa. */
export async function jornadaHoje(caller: DB) {
  const { data, error } = await caller.rpc("jornada_hoje" as never);
  if (error) fail(error);
  return data as unknown as {
    agora: string;
    dia: string;
    dia_util: boolean;
    feriado: string | null;
    expediente: string;
    pode_gerar_tarefa: boolean;
    proxima_janela: string;
    config: Record<string, string | number | boolean | null>;
  };
}

/* ---------------------------------------------------------------------
 * Concluir a conferência de um chip direto do painel de tarefas
 * ------------------------------------------------------------------- */

/**
 * A tarefa de conferência termina com uma decisão sobre o chip. O dono pediu
 * que isso seja feito DENTRO do painel: escolher o resultado e confirmar ali
 * mesmo, sem ter que achar o chip na tela de Chips.
 *
 * O banco faz as duas coisas numa transação só (complete_task_with_result):
 * aplica a ação real no chip, com rastro de quem fez, e conclui a tarefa.
 */
export async function confirmTaskResult(
  caller: DB,
  userId: string,
  input: {
    id: string;
    result: "cancelado" | "nao_cancelado" | "reativado";
    activation?: string | undefined;
    note?: string | undefined;
  },
) {
  const { data, error } = await caller.rpc("complete_task_with_result" as never, {
    p_task: input.id,
    p_result: input.result,
    p_activation: input.activation ?? null,
    p_note: input.note ?? null,
    p_actor: userId,
  } as never);
  if (error) fail(error);
  return data as unknown as { ok: boolean; acao: string | null };
}

export async function assignTask(caller: DB, input: { id: string; target: string; expected: string | null }) {
  const { error } = await caller.rpc("assign_team_task" as never, {
    p_task: input.id, p_target: input.target, p_expected: input.expected,
  } as never);
  if (error) fail(error);
  try {
    const { enviarParaTodos } = await import("./push.server");
    const result = await enviarParaTodos(caller, "Tarefa atribuída a você",
      "Abra a tarefa para conferir o prazo.", { tipo: "tarefa", url: "/tarefas?foco=" + input.id }, input.target);
    return { push: result.enviados };
  } catch {
    // O responsável e o aviso no sino já foram gravados na mesma transação.
    return { push: 0 };
  }
}
