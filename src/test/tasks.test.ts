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

  it("exige título com pelo menos 3 letras e responsável", () => {
    expect(() =>
      saveTaskSchema.parse({ title: "ab", assigned_to: "00000000-0000-0000-0000-000000000000" }),
    ).toThrow();
    expect(() => saveTaskSchema.parse({ title: "Ligar para a Meta" })).toThrow();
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
        assigned_to: "11111111-1111-4111-8111-111111111111",
      });
      expect(t.kind).toBe(kind);
    }
  });

  it("recusa data fora do formato brasileiro de armazenamento", () => {
    expect(() =>
      saveTaskSchema.parse({
        title: "Conferir",
        assigned_to: "11111111-1111-4111-8111-111111111111",
        due_date: "08/12/2026",
      }),
    ).toThrow();
  });
});
