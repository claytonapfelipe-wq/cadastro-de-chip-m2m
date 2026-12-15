import { describe, it, expect } from "vitest";
import { taskFilterSchema } from "@/lib/api/tasks.functions";

/**
 * As pendências do próprio sistema (valor de venda, IMEI, CPF, prazo) entram
 * no mesmo quadro de Tarefas, sem dono, para qualquer colaborador pegar.
 *
 * Elas precisam de um filtro próprio: no meio das rotinas do dia elas
 * sumiriam, e é justamente o trabalho que ninguém é obrigado a fazer.
 */
describe("filtro de pendências do sistema", () => {
  it("aceita o filtro 'sistema'", () => {
    expect(taskFilterSchema.safeParse({ situacao: "sistema" }).success).toBe(true);
  });

  it("continua aceitando os filtros de antes", () => {
    for (const s of ["abertas", "concluidas", "todas", "minhas"]) {
      expect(taskFilterSchema.safeParse({ situacao: s }).success).toBe(true);
    }
  });

  it("sem filtro, assume 'abertas'", () => {
    const r = taskFilterSchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.situacao).toBe("abertas");
  });

  it("recusa filtro inventado", () => {
    expect(taskFilterSchema.safeParse({ situacao: "qualquer" }).success).toBe(false);
  });
});
