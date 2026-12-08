import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  myTasks: vi.fn(),
  setStatus: vi.fn(),
  sync: vi.fn(),
  save: vi.fn(),
  team: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/api/tasks.functions", () => ({
  myTasksFn: mocks.myTasks,
  setTaskStatusFn: mocks.setStatus,
  syncTasksFn: mocks.sync,
  saveTaskFn: mocks.save,
  teamFn: mocks.team,
  taskFilterSchema: {
    parse: (v: { situacao?: string }) => ({ situacao: v.situacao ?? "abertas" }),
  },
}));

import { Tarefas } from "@/routes/_authenticated/tarefas";

function montar(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const tarefa = (over: Record<string, unknown> = {}) => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  title: "Conferir cancelamento: 5511999990000",
  detail: "Confirmar com a operadora se o cancelamento foi concluído.",
  kind: "conferir_cancelamento",
  status: "pendente",
  due_date: "2026-12-08",
  chip_id: null,
  done_note: null,
  assigned_name: "Clayton",
  assigned_to: null,
  iccid: null,
  msisdn: null,
  carrier_name: "Vivo",
  ...over,
});

describe("central de tarefas", () => {
  it("mostra as tarefas abertas com o tipo e a operadora", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [tarefa()],
      counts: { pendentes: 1, atrasadas: 0, hoje: 1, concluidas_hoje: 3 },
      is_admin: false,
    });

    montar(<Tarefas />);

    expect(await screen.findByText(/Conferir cancelamento: 5511999990000/)).toBeTruthy();
    expect(screen.getByText("Cancelamento")).toBeTruthy();
    expect(screen.getByText("Vivo", { exact: false })).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("quando não há tarefa, explica como gerar", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [],
      counts: { pendentes: 0, atrasadas: 0, hoje: 0, concluidas_hoje: 0 },
      is_admin: false,
    });

    montar(<Tarefas />);

    expect(await screen.findByText(/Nenhuma tarefa aberta/)).toBeTruthy();
    expect(screen.getAllByText(/Gerar tarefas de hoje/).length).toBeGreaterThan(0);
  });

  it("mostra o botão de criar apenas para administrador", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [],
      counts: { pendentes: 0, atrasadas: 0, hoje: 0, concluidas_hoje: 0 },
      is_admin: true,
    });

    montar(<Tarefas />);
    expect(await screen.findByText("Nova tarefa")).toBeTruthy();
  });

  it("marca a tarefa atrasada", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [tarefa({ due_date: "2020-01-01" })],
      counts: { pendentes: 1, atrasadas: 1, hoje: 0, concluidas_hoje: 0 },
      is_admin: false,
    });

    montar(<Tarefas />);
    expect(await screen.findByText("Atrasada")).toBeTruthy();
  });
});
