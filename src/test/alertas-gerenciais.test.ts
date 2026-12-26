import { expect, it } from "vitest";
import { alertasGerenciais } from "@/lib/alertas-gerenciais";

const agora = Date.parse("2026-12-26T02:00:00Z");
const t = { id: "a", status: "pendente", personal: false, due_date: "2026-12-25",
  created_at: "2026-12-26T00:00:00Z", claimed_by: null, assigned_to: null };

it("usa duas horas completas, data de São Paulo e exclui tarefas futuras", () => {
  expect(alertasGerenciais([t], true, agora - 1)).toEqual([]);
  expect(alertasGerenciais([t, {...t, due_date:"2026-12-26"}], true, agora)).toEqual(["a"]);
});
it("retira as assumidas ou atribuídas de hoje e mantém as vencidas uma vez", () => {
  const vencida = {...t, id:"b", due_date:"2026-12-24"};
  expect(alertasGerenciais([{...t, claimed_by:"u"}, {...t, assigned_to:"u"}, vencida,
    {...vencida,id:"c",claimed_by:"u"}], true, agora)).toEqual(["b","c"]);
});
it("exclui agenda, tarefas encerradas e consultas sem privilégio", () => {
  expect(alertasGerenciais([t], false, agora)).toEqual([]);
  expect(alertasGerenciais([{...t, personal:true}, {...t,status:"concluida"}], true, agora)).toEqual([]);
});
