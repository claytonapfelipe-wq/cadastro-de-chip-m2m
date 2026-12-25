import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { owned, advance, useTeamReminders } from "@/components/app/TeamReminders";
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/tasks.functions", () => ({ myTasksFn: async () => ({ rows }) }));
const task = {
  id: "1",
  title: "Conferir estoque",
  status: "pendente",
  personal: false,
  claimed_by: "a",
};
const rows = [
  task,
  { ...task, id: "2", title: "Ligar para cliente" },
  { ...task, id: "3", personal: true },
  { ...task, id: "4", claimed_by: "b" },
  { ...task, id: "5", status: "concluida" },
];
afterEach(() => {
  cleanup();
  localStorage.clear();
});
it("exclui agenda, tarefas alheias, devolvidas e concluídas", () => {
  expect(owned([...rows, { ...task, claimed_by: null }], "a")).toEqual(rows.slice(0, 2));
});
it("avisa uma vez após o prazo e descarta tarefas devolvidas", () => {
  const prefs = {
    "1": { high: true, minutes: 15, next: 100 },
    "2": { high: false, minutes: 0, next: 0 },
  };
  expect(advance(rows, prefs, 99).due).toEqual([]);
  const { due, next } = advance(rows, prefs, 100);
  expect(due).toEqual([task]);
  expect(next["1"]?.next).toBe(900100);
  expect(advance(rows, next, 101).due).toEqual([]);
  expect(advance([], next, 900101)).toEqual({ due: [], next: {} });
});
function Panel() {
  return useTeamReminders("a");
}
it("prioriza sem reiniciar o intervalo e salva somente para o responsável", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Panel />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Tarefas comigo (2)"));
  fireEvent.change(screen.getByLabelText(/Intervalo de avisos para Ligar/), {
    target: { value: "30" },
  });
  const stored = () => JSON.parse(localStorage.getItem("carblock:team:v1:a")!)["2"];
  const next = stored().next;
  fireEvent.click(screen.getAllByRole("checkbox")[1]!);
  expect(stored()).toEqual({ high: true, minutes: 30, next });
  expect(screen.getAllByRole("group")[0]).toHaveTextContent("Ligar para cliente");
  expect(localStorage.getItem("carblock:team:v1:b")).toBeNull();
});

const notify = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: notify }));
it("exibe um aviso vencido apenas após confirmar o responsável e agenda o próximo", async () => {
  const key = "carblock:team:v1:a";
  const past = { minutes: 15, high: true, next: 1 };
  localStorage.setItem(key, JSON.stringify({ "1": past, "4": past }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Panel />
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining("Prioridade alta"),
    expect.objectContaining({ description: expect.stringContaining("uma tarefa") }),
  );
  const saved = JSON.parse(localStorage.getItem(key)!);
  expect(saved["1"].next).toBeGreaterThan(Date.now());
  expect(saved["4"]).toBeUndefined();
});
