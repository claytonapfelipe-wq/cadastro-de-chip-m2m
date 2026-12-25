import { describe, expect, it } from "vitest";
import { taskFilterSchema, saveTaskSchema, personalTaskSchema } from "@/lib/api/tasks.functions";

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

describe("agenda pessoal com horário e avisos",()=>{
  const dados={title:"Conferir rastreadores",due_date:"2026-12-26"};
  it("define 09:00, intervalo 60 minutos e 3 avisos como padrão",()=>{
    const r=personalTaskSchema.parse(dados);
    expect(r).toMatchObject({remind_time:"09:00",reminder_interval_minutes:60,reminder_limit:3});
  });
  it("aceita hora configurada e intervalo em minutos",()=>{
    const r=personalTaskSchema.parse({...dados,remind_time:"14:30",reminder_interval_minutes:15,reminder_limit:10});
    expect(r).toMatchObject({remind_time:"14:30",reminder_interval_minutes:15,reminder_limit:10});
  });
  it("rejeita horário inválido e avisos abusivos",()=>{
    for(const values of [{remind_time:"25:99"},{reminder_interval_minutes:1},{reminder_limit:99}])
      expect(personalTaskSchema.safeParse({...dados,...values}).success).toBe(false);
  });
});
