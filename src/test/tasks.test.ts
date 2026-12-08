import { describe, expect, it } from "vitest";
import { taskFilterSchema, saveTaskSchema } from "@/lib/api/tasks.functions";

describe("central de tarefas", () => {
  it("mostra as tarefas abertas por padrão", () => {
    expect(taskFilterSchema.parse({}).situacao).toBe("abertas");
  });

  it("aceita as três visões", () => {
    for (const s of ["abertas", "concluidas", "todas"] as const) {
      expect(taskFilterSchema.parse({ situacao: s }).situacao).toBe(s);
    }
  });

  it("recusa situação inventada", () => {
    expect(() => taskFilterSchema.parse({ situacao: "arquivadas" })).toThrow();
  });

  it("exige título com pelo menos 3 letras", () => {
    expect(() => saveTaskSchema.parse({ title: "ab" })).toThrow();
  });

  it("não exige responsável: a tarefa é da equipe", () => {
    // Decisão do dono (08/12/2026): qualquer colaborador assume a pendência.
    const t = saveTaskSchema.parse({ title: "Ligar para a Meta" });
    expect(t.assigned_to).toBeUndefined();
  });

  it("aceita tarefa manual completa", () => {
    const t = saveTaskSchema.parse({
      title: "Ligar para a Meta",
      assigned_to: "11111111-1111-4111-8111-111111111111",
      due_date: "2026-12-08",
    });
    expect(t.kind).toBe("manual");
  });

  it("aceita os quatro tipos de tarefa", () => {
    for (const kind of [
      "conferir_cancelamento",
      "conferir_ativacao",
      "conferir_reativacao",
      "manual",
    ] as const) {
      const t = saveTaskSchema.parse({
        title: "Conferir linha",
        kind,
      });
      expect(t.kind).toBe(kind);
    }
  });

  it("recusa data fora do formato brasileiro de armazenamento", () => {
    expect(() =>
      saveTaskSchema.parse({
        title: "Conferir",
        due_date: "08/12/2026",
      }),
    ).toThrow();
  });
});
