import { z } from "zod";

/** Uma tentativa de cancelamento registrada (tabela cancellation_attempts). */
export const cancellationAttemptSchema = z.object({
  attempt_number: z.number().int().min(1),
  sent_at: z.string(),
  deadline: z.string(),
  result: z.enum(["pendente", "cancelado", "nao_cancelado"]),
  resolved_at: z.string().nullable(),
  resolved_by_name: z.string().nullable(),
  notes: z.string().nullable(),
  hours_left: z.number(),
});
export type CancellationAttempt = z.infer<typeof cancellationAttemptSchema>;

export const cancellationAttemptList = z.array(cancellationAttemptSchema);

/** Reenvio: exige que o prazo da tentativa pendente já tenha vencido. */
export const resendCancellationSchema = z
  .object({
    chip: z.string().uuid(),
    revision: z.number().int().positive(),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

export const listAttemptsSchema = z
  .object({ chip: z.string().uuid() })
  .strict();

/**
 * Quantas tentativas sem sucesso antes de a equipe escalar o caso.
 * Fica explícito no código para não virar número escondido na tela.
 */
export const ESCALATION_AFTER_ATTEMPTS = 3;

/** Rótulos usados na interface. */
export const attemptResultLabel: Record<CancellationAttempt["result"], string> = {
  pendente: "Aguardando operadora",
  cancelado: "Cancelado",
  nao_cancelado: "Não cancelado",
};

/** Verdadeiro quando a tentativa pendente já passou do prazo de 72h úteis. */
export function attemptIsOverdue(a: CancellationAttempt): boolean {
  return a.result === "pendente" && new Date(a.deadline).getTime() <= Date.now();
}

/** Tentativa pendente (no máximo uma por chip, garantido pelo banco). */
export function pendingAttempt(list: CancellationAttempt[]): CancellationAttempt | undefined {
  return list.find((a) => a.result === "pendente");
}

/** Número de tentativas que já terminaram sem cancelar. */
export function failedAttemptCount(list: CancellationAttempt[]): number {
  return list.filter((a) => a.result === "nao_cancelado").length;
}

/** Precisa escalar quando já houve tentativas demais sem sucesso. */
export function needsEscalation(list: CancellationAttempt[]): boolean {
  return failedAttemptCount(list) >= ESCALATION_AFTER_ATTEMPTS;
}
