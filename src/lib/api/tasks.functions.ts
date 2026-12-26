import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";

export const taskFilterSchema = z.object({
  situacao: z
    .enum(["abertas", "concluidas", "todas", "minhas", "sistema"])
    .default("abertas"),
});

export const myTasksFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskFilterSchema>) => taskFilterSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).myTasks(context.supabase, data),
    ),
  );

export const saveTaskSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3, "Descreva a tarefa em pelo menos 3 caracteres.").max(160),
  detail: z.string().trim().max(600).optional(),
  kind: z
    .enum([
      "conferir_cancelamento",
      "conferir_ativacao",
      "conferir_reativacao",
      "estoque_baixo",
      "agenda_vencida",
      "agenda_hoje",
      "manual",
    ])
    .default("manual"),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.").optional(),
  // Opcional: no modelo de equipe a tarefa não tem dono fixo.
  assigned_to: z.string().uuid().optional(),
  chip_id: z.string().uuid().optional(),
});

export const saveTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof saveTaskSchema>) => saveTaskSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).saveTask(context.supabase, data as never),
    ),
  );

export const taskStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["concluida", "pendente"]),
  note: z.string().trim().max(400).optional(),
});

export const setTaskStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskStatusSchema>) => taskStatusSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).setTaskStatus(
        context.supabase,
        context.userId,
        data.id,
        data.status,
        data.note,
      ),
    ),
  );

export const syncTasksFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).syncDailyTasks(context.supabase, context.userId),
    ),
  );

export const taskBadgeFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./tasks.server")).taskBadge(context.supabase)),
  );

export type TeamMember = { id: string; username: string; full_name: string; role: string };

export const teamFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase
        .from("profiles")
        .select("id, username, full_name, user_roles!inner(role)")
        .eq("active", true)
        .order("full_name");
      if (error) throw new Error("Não foi possível carregar a equipe.");
      return (data ?? []).map((p) => ({
        id: p.id as string,
        username: p.username as string,
        full_name: p.full_name as string,
        role: ((p.user_roles as unknown as { role: string }[])?.[0]?.role ?? "colaborador") as string,
      })) as TeamMember[];
    }),
  );


export const taskIdSchema = z.object({ id: z.string().uuid() });

export const claimTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskIdSchema>) => taskIdSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).claimTask(context.supabase, context.userId, data.id),
    ),
  );

export const releaseTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskIdSchema>) => taskIdSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).releaseTask(context.supabase, context.userId, data.id),
    ),
  );

export const personalFilterSchema = z.object({
  incluirConcluidas: z.boolean().default(false),
});

export const myPersonalTasksFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof personalFilterSchema>) => personalFilterSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).myPersonalTasks(context.supabase, data.incluirConcluidas),
    ),
  );

export const personalTaskSchema = z.object({
  remind_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("09:00"),
  reminder_interval_minutes: z.coerce.number().int().min(15).max(1440).default(60),
  reminder_limit: z.coerce.number().int().min(1).max(20).default(3),
  title: z.string().trim().min(3, "Descreva a tarefa em pelo menos 3 caracteres.").max(160),
  detail: z.string().trim().max(600).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  repeat: z.enum(["uma_vez", "semanal", "mensal"]).default("uma_vez"),
  weekday: z.coerce.number().int().min(0).max(6).optional(),
  month_day: z.coerce.number().int().min(1).max(28).optional(),
});

export const createPersonalTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof personalTaskSchema>) => personalTaskSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).createPersonalTask(context.supabase, data),
    ),
  );

export const personalTaskEditSchema = personalTaskSchema.extend({
  id: z.string().uuid(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data."),
  reason: z.string().trim().min(1, "Informe a justificativa.").max(600),
  expected_revision: z.number().int().positive(),
}).strict().superRefine((data, ctx) => {
  if (data.repeat === "semanal" && data.weekday === undefined)
    ctx.addIssue({ code: "custom", path: ["weekday"], message: "Escolha o dia da semana." });
  if (data.repeat === "mensal" && data.month_day === undefined)
    ctx.addIssue({ code: "custom", path: ["month_day"], message: "Escolha o dia do mês." });
  const [year, month, day] = data.due_date.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day));
  if (date.toISOString().slice(0, 10) !== data.due_date)
    ctx.addIssue({ code: "custom", path: ["due_date"], message: "Informe uma data válida." });
});

export const updatePersonalTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof personalTaskEditSchema>) => personalTaskEditSchema.parse(i))
  .handler(({ data, context }) => {
    const { id, ...payload } = data;
    return safeOperation(async () =>
      (await import("./tasks.server")).updatePersonalTask(context.supabase, id, payload),
    );
  });

export const personalTaskHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskIdSchema>) => taskIdSchema.parse(i))
  .handler(({ data, context }) => safeOperation(async () =>
    (await import("./tasks.server")).personalTaskHistory(context.supabase, data.id),
  ));

/** Conclui lembrete pessoal, mantendo o histórico e gerando a próxima recorrência. */
export const completePersonalTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: {id:string}) => z.object({id:z.string().uuid()}).parse(i))
  .handler(({data,context}) =>
    safeOperation(async () =>
      (await import("./tasks.server")).setTaskStatus(context.supabase,context.userId,
        data.id,"concluida"),
    ),
  );

export const deletePersonalTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).deletePersonalTask(context.supabase, data.id),
    ),
  );

export const jornadaHojeFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./tasks.server")).jornadaHoje(context.supabase)),
  );

export const taskResultSchema = z.object({
  id: z.string().uuid(),
  result: z.enum(["cancelado", "nao_cancelado", "reativado"]),
  activation: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(400).optional(),
});

/** Concluir a conferência do chip dentro do painel de tarefas. */
export const confirmTaskResultFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof taskResultSchema>) => taskResultSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./tasks.server")).confirmTaskResult(context.supabase, context.userId, data),
    ),
  );

/**
 * Recalcula as pendências do próprio sistema (valor de venda faltando, IMEI,
 * CPF…) e as coloca no quadro de Tarefas, sem dono, para qualquer um pegar.
 *
 * Idempotente: rodar de novo só atualiza o texto das que já estão abertas.
 */
export const gerarPendenciasFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("gerar_tarefas_pendentes" as never, {
        p_actor: context.userId,
      } as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        criadas: number;
        atualizadas: number;
        fechadas: number;
        sem_venda: number;
        sem_imei: number;
        imei_repetido: number;
        prazo_vencido: number;
        sem_cpf: string | null;
      };
    }),
  );

export const assignTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; target: string; expected: string | null }) =>
    z.object({ id: z.string().uuid(), target: z.string().uuid(), expected: z.string().uuid().nullable() }).parse(input))
  .handler(({ context, data }) => safeOperation(async () =>
    (await import("./tasks.server")).assignTask(context.supabase, data)));
