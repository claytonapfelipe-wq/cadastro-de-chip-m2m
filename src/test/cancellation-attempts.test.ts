import { describe, it, expect } from "vitest";
import {
  attemptIsOverdue,
  pendingAttempt,
  failedAttemptCount,
  needsEscalation,
  ESCALATION_AFTER_ATTEMPTS,
  resendCancellationSchema,
  type CancellationAttempt,
} from "@/lib/cancellation-attempts";

function attempt(
  n: number,
  result: CancellationAttempt["result"],
  deadlineOffsetHours = 10,
): CancellationAttempt {
  return {
    attempt_number: n,
    sent_at: new Date(Date.now() - 86400000).toISOString(),
    deadline: new Date(Date.now() + deadlineOffsetHours * 3600000).toISOString(),
    result,
    resolved_at: result === "pendente" ? null : new Date().toISOString(),
    resolved_by_name: null,
    notes: null,
    hours_left: deadlineOffsetHours,
  };
}

describe("tentativas de cancelamento", () => {
  it("identifica a tentativa pendente", () => {
    const lista = [attempt(1, "nao_cancelado"), attempt(2, "pendente")];
    expect(pendingAttempt(lista)?.attempt_number).toBe(2);
  });

  it("não considera vencida uma tentativa dentro do prazo", () => {
    expect(attemptIsOverdue(attempt(1, "pendente", 10))).toBe(false);
  });

  it("considera vencida a tentativa com prazo no passado", () => {
    expect(attemptIsOverdue(attempt(1, "pendente", -1))).toBe(true);
  });

  it("nunca considera vencida uma tentativa já encerrada", () => {
    expect(attemptIsOverdue(attempt(1, "nao_cancelado", -100))).toBe(false);
    expect(attemptIsOverdue(attempt(1, "cancelado", -100))).toBe(false);
  });

  it("conta apenas as tentativas que terminaram sem cancelar", () => {
    const lista = [attempt(1, "nao_cancelado"), attempt(2, "nao_cancelado"), attempt(3, "pendente")];
    expect(failedAttemptCount(lista)).toBe(2);
  });

  it("sinaliza escalada a partir do limite definido", () => {
    const abaixo = Array.from({ length: ESCALATION_AFTER_ATTEMPTS - 1 }, (_, i) =>
      attempt(i + 1, "nao_cancelado"),
    );
    expect(needsEscalation(abaixo)).toBe(false);
    expect(needsEscalation([...abaixo, attempt(ESCALATION_AFTER_ATTEMPTS, "nao_cancelado")])).toBe(
      true,
    );
  });

  it("aceita reenvio com observação vazia", () => {
    const d = resendCancellationSchema.safeParse({
      chip: "11111111-1111-4111-8111-111111111111",
      revision: 3,
    });
    expect(d.success).toBe(true);
    if (d.success) expect(d.data.notes).toBe("");
  });

  it("recusa observação acima de 2000 caracteres", () => {
    const d = resendCancellationSchema.safeParse({
      chip: "11111111-1111-4111-8111-111111111111",
      revision: 3,
      notes: "x".repeat(2001),
    });
    expect(d.success).toBe(false);
  });

  it("recusa reenvio sem revisão válida", () => {
    const d = resendCancellationSchema.safeParse({
      chip: "11111111-1111-4111-8111-111111111111",
      revision: 0,
    });
    expect(d.success).toBe(false);
  });
});
