import { expect, it } from "vitest";
import { produtividade, mediaResolucao } from "@/lib/produtividade";

const hoje = "2026-12-25";
const tarefa = {
  personal: false,
  status: "pendente",
  claimed_by: "a",
  claimed_name: "Ana",
  done_by: null,
  done_by_name: null,
  due_date: "2026-12-24",
  created_at: "2026-12-25T01:00:00Z",
  done_at: null,
};
const feita = {
  ...tarefa,
  status: "concluida",
  done_by: "b",
  done_by_name: "Bia",
  done_at: "2026-12-25T02:30:00Z",
};

it("separa a fila livre e exclui lembretes particulares", () => {
  const linhas = produtividade(
    [tarefa, { ...tarefa, personal: true }, { ...tarefa, claimed_by: null, due_date: hoje }],
    hoje,
    1,
  );
  expect(linhas.map((p) => [p.nome, p.abertas, p.atrasadas])).toEqual([
    ["Ana", 1, 1],
    ["Sem responsável", 1, 0],
    ["Equipe", 2, 1],
  ]);
});
it("usa o dia de São Paulo e atribui a quem concluiu", () => {
  expect(produtividade([feita], hoje, 1)[0]?.concluidas).toBe(0);
  const [p] = produtividade([feita], hoje, 7);
  expect(p?.nome).toBe("Bia");
  expect(mediaResolucao(p!)).toBe("1 h 30 min");
});
it("exclui intervalos inválidos da média e mantém o total de conclusões", () => {
  const total = produtividade([feita, { ...feita, created_at: "" }], hoje, 30).at(-1)!;
  expect(total.concluidas).toBe(2);
  expect(mediaResolucao(total)).toBe("1 h 30 min");
});

import { filtroEquipe, ordenarDestinos, metricas, type Metrica } from "@/lib/produtividade";
it("cada número da equipe abre exatamente as tarefas contabilizadas", () => {
  const tarefas = [
    tarefa,
    feita,
    { ...feita, done_at: "2026-12-25T03:30:00Z" },
    { ...tarefa, claimed_by: null, assigned_to: "c", assigned_name: "Caio", due_date: hoje },
    { ...tarefa, claimed_by: null },
    { ...tarefa, personal: true },
  ];
  const rows = produtividade(tarefas, hoje, 7);
  expect(rows.find((p) => p.id === "b")).toMatchObject({ noPrazo: 1, concluidas: 2 });
  expect(rows.find((p) => p.id === "c")).toMatchObject({ hoje: 1, abertas: 1 });
  for (const p of rows)
    for (const metrica of Object.keys(metricas) as Metrica[]) {
      const filter = filtroEquipe({ id: p.id, nome: p.nome, metrica, dias: 7 }, hoje);
      expect(tarefas.filter(filter)).toHaveLength(p[metrica]);
    }
});
it("sugere a menor fila e respeita titular atual e atribuição fixa", () => {
  const pessoas = [
    { id: "a", nome: "Ana" },
    { id: "b", nome: "Bia" },
    { id: "c", nome: "Caio" },
  ];
  const tasks = [
    tarefa,
    { ...tarefa, claimed_by: "c", due_date: hoje },
    { ...tarefa, claimed_by: "b", personal: true },
  ];
  expect(ordenarDestinos(pessoas, tasks, hoje, null, null).map((p) => p.id)).toEqual([
    "b",
    "c",
    "a",
  ]);
  expect(ordenarDestinos(pessoas, tasks, hoje, "b", "a").map((p) => p.id)).toEqual(["a"]);
  expect(ordenarDestinos(pessoas, tasks, hoje, "a", "a")).toEqual([]);
});

import { gargalos } from "@/lib/produtividade";
it("conta amanhã até o terceiro dia, inclusive na virada de ano", () => {
  const tasks = ["2026-12-30", "2026-12-31", "2027-01-02", "2027-01-03"].map((due_date) => ({
    ...tarefa,
    due_date,
  }));
  const today = "2026-12-30";
  expect(produtividade(tasks, today, 7).at(-1)?.proximas).toBe(2);
  expect(
    tasks
      .filter(filtroEquipe({ id: "total", nome: "Equipe", metrica: "proximas", dias: 7 }, today))
      .map((t) => t.due_date),
  ).toEqual(["2026-12-31", "2027-01-02"]);
});
it("prioriza o tipo com mais atrasos e exclui tarefas privadas e concluídas", () => {
  const late = { ...tarefa, kind: "manual" };
  expect(
    gargalos(
      [
        late,
        { ...late, claimed_by: null, due_date: "2026-12-10" },
        { ...late, kind: "estoque_baixo", assigned_to: "x", claimed_by: null },
        { ...late, personal: true },
        { ...late, status: "concluida" },
        { ...late, due_date: hoje },
      ],
      hoje,
    ),
  ).toEqual([
    { kind: "manual", late: 2, free: 1, first: "2026-12-10" },
    { kind: "estoque_baixo", late: 1, free: 0, first: "2026-12-24" },
  ]);
});
