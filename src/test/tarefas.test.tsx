vi.mock("@/components/app/DisputeTasks",()=>({DisputeTasks:()=>null}));
vi.mock("@/lib/api/settings.functions", () => ({ monthlyReviewFn: vi.fn(async () => []), noticeTargetsFn: vi.fn(async () => [{ id:"destino", nome:"Maria", usuario:"maria", aparelhos:1 }]) }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  myTasks: vi.fn(),
  assign: vi.fn(),
  setStatus: vi.fn(),
  sync: vi.fn(),
  save: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/api/tasks.functions", () => ({
  myTasksFn: mocks.myTasks,
  assignTaskFn: mocks.assign,
  setTaskStatusFn: mocks.setStatus,
  syncTasksFn: mocks.sync,
  saveTaskFn: mocks.save,
  claimTaskFn: mocks.claim,
  releaseTaskFn: mocks.release,
  jornadaHojeFn: vi.fn(async () => ({ pode_gerar_tarefa: true, dia_util: true, feriado: null })),
  confirmTaskResultFn: vi.fn(async () => ({ ok: true, acao: "chip_cancelado" })),
  // Recalcular as pendências do próprio sistema (valor de venda, IMEI, CPF).
  gerarPendenciasFn: vi.fn(async () => ({
    criadas: 0,
    atualizadas: 0,
    fechadas: 0,
    sem_venda: 0,
    sem_imei: 0,
    imei_repetido: 0,
    prazo_vencido: 0,
    sem_cpf: null,
  })),
  taskFilterSchema: { parse: (v: { situacao?: string }) => ({ situacao: v.situacao ?? "abertas" }) },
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
  assigned_name: null,
  assigned_to: null,
  claimed_by: null,
  claimed_name: null,
  claimed_by_me: false,
  done_by: null,
  done_by_name: null,
  done_at: null,
  iccid: null,
  msisdn: null,
  carrier_name: "Vivo",
  ...over,
});

describe("tarefas da equipe", () => {
  it("mostra a tarefa a todos, sem dono fixo, com botão de assumir", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [tarefa()],
      counts: { pendentes: 1, atrasadas: 0, hoje: 1, comigo: 0, sem_dono: 1, concluidas_hoje: 3 },
      is_admin: false,
    });

    montar(<Tarefas />);

    expect(await screen.findByText(/Conferir cancelamento: 5511999990000/)).toBeTruthy();
    expect(screen.getByText("Assumir")).toBeTruthy();
    expect(screen.getByText("Concluir")).toBeTruthy();
  });

  it("mostra com quem está a pendência quando já foi assumida", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [tarefa({ claimed_by: "x", claimed_name: "Suellyn Alves" })],
      counts: { pendentes: 1, atrasadas: 0, hoje: 1, comigo: 0, sem_dono: 0, concluidas_hoje: 0 },
      is_admin: false,
    });

    montar(<Tarefas />);
    expect(await screen.findByText(/com Suellyn Alves/)).toBeTruthy();
  });

  it("quando é minha, oferece devolver e não assumir", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [tarefa({ claimed_by_me: true, claimed_by: "eu", claimed_name: "Eu" })],
      counts: { pendentes: 1, atrasadas: 0, hoje: 1, comigo: 1, sem_dono: 0, concluidas_hoje: 0 },
      is_admin: false,
    });

    montar(<Tarefas />);
    expect(await screen.findByText("Devolver")).toBeTruthy();
    expect(screen.queryByText("Assumir")).toBeNull();
    expect(screen.getByText("Com você")).toBeTruthy();
  });

  it("registra quem concluiu", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [
        tarefa({ status: "concluida", done_by_name: "Arthur Rodrigues Felipe", claimed_name: null }),
      ],
      counts: { pendentes: 0, atrasadas: 0, hoje: 0, comigo: 0, sem_dono: 0, concluidas_hoje: 1 },
      is_admin: false,
    });

    montar(<Tarefas />);
    expect(await screen.findByText(/concluída por Arthur Rodrigues Felipe/)).toBeTruthy();
  });

  it("colaborador vê o quadro da equipe, sem botão de criar", async () => {
    mocks.myTasks.mockResolvedValue({
      rows: [],
      counts: { pendentes: 0, atrasadas: 0, hoje: 0, comigo: 0, sem_dono: 0, concluidas_hoje: 0 },
      is_admin: false,
    });

    montar(<Tarefas />);
    expect(await screen.findByText(/Nenhuma tarefa em aberto/)).toBeTruthy();
    expect(screen.queryByText("Nova tarefa")).toBeNull();
  });
});

it("administrador revisa a pessoa antes de atribuir", async () => {
  mocks.myTasks.mockResolvedValue({ rows:[tarefa()], counts:{pendentes:1}, is_admin:true });
  mocks.assign.mockResolvedValue({push:1});
  montar(<Tarefas />);
  fireEvent.click(await screen.findByText("Atribuir"));
  await screen.findByText("Maria (@maria)");
  fireEvent.change(screen.getByLabelText("Novo responsável"), {target:{value:"destino"}});
  expect(mocks.assign).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirmar atribuição"));
  await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith({
    data:{id:tarefa().id, target:"destino", expected:null}
  }));
});

it("mantém o vencimento escolhido e aguarda confirmação para atribuir",async()=>{
 mocks.assign.mockClear();
 mocks.myTasks.mockResolvedValue({ rows:[], counts:{},is_admin:true });
 mocks.save.mockResolvedValue(tarefa().id);
 montar(<Tarefas/>);
 fireEvent.click(await screen.findByText("Nova tarefa"));
 fireEvent.change(screen.getByLabelText("Tarefa"),{target:{value:"Checar cadastro"}});
 fireEvent.change(screen.getByLabelText("Vencimento"),{target:{value:"2027-03-15"}});
 fireEvent.click(screen.getByText("Criar e atribuir"));
 fireEvent.click(await screen.findByText("Usar sugestão"));
 expect(mocks.save).toHaveBeenCalledWith({data:expect.objectContaining({due_date:"2027-03-15",title:"Checar cadastro"})});
 expect(mocks.assign).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("Confirmar atribuição"));
 await waitFor(()=>expect(mocks.assign).toHaveBeenCalledWith({data:{id:tarefa().id,target:"destino",expected:null}}));
});
it("destaca só as prioritárias sem responsável e permite voltar ao quadro",async()=>{
 mocks.myTasks.mockResolvedValue({rows:[tarefa({title:"Livre"}),tarefa({id:"b",title:"Já atribuída",claimed_by:"abc"})],counts:{},gerenciais:[tarefa().id,"b"],is_admin:true});
 montar(<Tarefas/>);
 fireEvent.click(await screen.findByText("Revisar distribuição"));
 expect(screen.getByText("Livre")).toBeTruthy();
 expect(screen.queryByText("Já atribuída")).toBeNull();
 fireEvent.click(screen.getByText("Limpar filtros"));
 expect(screen.getByText("Já atribuída")).toBeTruthy();
});

it("abre as pendências de uma pessoa pela tabela da equipe",async()=>{
 mocks.myTasks.mockResolvedValue({rows:[tarefa({title:"Revisar linha",claimed_by:"a",claimed_name:"Ana"}),tarefa({id:"b",title:"Outra tarefa"})],counts:{},is_admin:true});
 montar(<Tarefas/>);
 const summary=await screen.findByText("Produtividade da equipe");
 fireEvent.click(summary);
 fireEvent.click(await screen.findByRole("button",{name:"Ana · Em aberto · 1"}));
 expect(screen.getByText("Revisar linha")).toBeTruthy();
 expect(screen.queryByText("Outra tarefa")).toBeNull();
 fireEvent.click(screen.getByText("Limpar seleção"));
 expect(screen.getByText("Outra tarefa")).toBeTruthy();
});

import { Produtividade } from "@/components/app/Produtividade";
it("abre a fila do painel e permite atribuição sem expor lembretes privados", async () => {
  mocks.myTasks.mockResolvedValue({
    is_admin: true,
    rows: [
      tarefa({ title: "Conferir fornecedor", due_date: "2020-01-01", personal: false }),
      tarefa({
        id: "outra",
        title: "Reposição",
        kind: "estoque_baixo",
        due_date: "2020-01-02",
        personal: false,
      }),
      tarefa({ id: "privada", title: "Agenda pessoal", personal: true, due_date: "2020-01-01" }),
    ],
  });
  montar(<Produtividade />);
  fireEvent.click(screen.getByText("Gestão e produtividade da equipe"));
  await screen.findByText("Conferir fornecedor");
  expect(screen.queryByText("Agenda pessoal")).toBeNull();
  fireEvent.click(screen.getByText("Cancelamento · 1"));
  expect(screen.queryByText("Reposição")).toBeNull();
  fireEvent.click(screen.getByText("Atribuir"));
  await screen.findByText("Atribuir tarefa");
  expect(screen.getByText("Confirmar atribuição")).toBeTruthy();
});
