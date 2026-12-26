import { expect, it } from "vitest";
import { produtividade, mediaResolucao } from "@/lib/produtividade";

const hoje = "2026-12-25";
const tarefa = {
  personal: false, status: "pendente", claimed_by: "a", claimed_name: "Ana",
  done_by: null, done_by_name: null, due_date: "2026-12-24",
  created_at: "2026-12-25T01:00:00Z", done_at: null,
};
const feita = { ...tarefa, status: "concluida", done_by: "b", done_by_name: "Bia", done_at: "2026-12-25T02:30:00Z" };

it("separa a fila livre e exclui lembretes particulares", () => {
  const linhas = produtividade([tarefa, {...tarefa, personal:true}, {...tarefa, claimed_by:null, due_date:hoje}], hoje, 1);
  expect(linhas.map(p => [p.nome,p.abertas,p.atrasadas])).toEqual([
    ["Ana",1,1],["Sem responsável",1,0],["Equipe",2,1],
  ]);
});
it("usa o dia de São Paulo e atribui a quem concluiu", () => {
  expect(produtividade([feita], hoje, 1)[0]?.concluidas).toBe(0);
  const [p] = produtividade([feita], hoje, 7);
  expect(p?.nome).toBe("Bia");
  expect(mediaResolucao(p!)).toBe("1 h 30 min");
});
it("exclui intervalos inválidos da média e mantém o total de conclusões", () => {
  const total = produtividade([feita, {...feita,created_at:""}], hoje, 30).at(-1)!;
  expect(total.concluidas).toBe(2);
  expect(mediaResolucao(total)).toBe("1 h 30 min");
});
