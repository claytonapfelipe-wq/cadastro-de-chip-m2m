import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChipRow } from "@/lib/chip-rules";
const mocks = vi.hoisted(() => ({ save: vi.fn(), imeiCheck: vi.fn(), action: vi.fn(), assign: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/reativacao.functions", () => ({
  prazoReativacaoFn: vi.fn(async () => "2027-01-07T13:00:00Z"),
}));
vi.mock("@/lib/api/chips.functions", () => ({
  saveChipFn: mocks.save,
  checkChipImeiFn: mocks.imeiCheck,
  chipActionFn: mocks.action,
  chipOptionsFn: vi.fn(),
  chipHistoryFn: vi.fn(),
}));
vi.mock("@/lib/api/customers.functions", () => ({ customersFn: vi.fn(async () => ({ rows: [], total: 0, pageSize: 25 })), customerIdentityFn: vi.fn(), assignChipFn: mocks.assign }));
import { ChipFormDialog, ChipActionDialog } from "@/components/app/ChipDialogs";

const chip: ChipRow = {
  id: "11111111-1111-4111-8111-111111111111",
  revision: 6,
  msisdn: "000123",
  iccid: "0012345678901234567890",
  imei: "000987",
  carrier_id: "22222222-2222-4222-8222-222222222222",
  supplier_id: "33333333-3333-4333-8333-333333333333",
  carrier_name: "Vivo",
  supplier_name: "Fornecedor de teste em memória",
  purchase_date: "2026-01-01",
  activation_date: "2026-02-01",
  activation_deadline: "2026-04-01",
  cancellation_sent_at: "2026-03-01T12:00:00Z",
  cancellation_effective_at: null,
  status: "em_cancelamento",
  notes: "",
  cost_cents: null,
  sale_cents: null,
};
const options = {
  carriers: [{ id: chip.carrier_id, name: "Vivo", active: true }],
  suppliers: [
    {
      id: chip.supplier_id,
      company_name: chip.supplier_name,
      active: true,
      carrier_ids: [chip.carrier_id],
    },
  ],
};
function mount(ui: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}
beforeEach(() => {
  mocks.save.mockReset();
  mocks.imeiCheck.mockReset();
  mocks.imeiCheck.mockResolvedValue({total:0,unchanged:true,rows:[]});
  mocks.action.mockReset();
  mocks.assign.mockReset();
});
afterEach(cleanup);
describe("controles de chips — confirmações e payload operacional", () => {
  it("IMEI repetido requer confirmação antes de gravar",async()=>{
    const conflict={id:"44444444-4444-4444-8444-444444444444",iccid:"89550531120043334483",imei:"864893030083235",status:"ativo",vinculado_cliente:true,vinculado_revendedor:false};
    mocks.save
      .mockResolvedValueOnce({ok:false,kind:"imei",conflicts:{total:1,unchanged:false,rows:[conflict]}})
      .mockResolvedValueOnce({ok:true,id:chip.id});
    const saved=vi.fn();
    mount(<ChipFormDialog initial={chip} options={options} onClose={vi.fn()} onSaved={saved}/>);
    fireEvent.click(screen.getByRole("button",{name:"Salvar chip"}));
    await screen.findByRole("button",{name:"Confirmar IMEI repetido e salvar"});
    expect(saved).not.toHaveBeenCalled();
    expect(mocks.save.mock.calls[0]?.[0].data.imeiConfirmed).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:"Confirmar IMEI repetido e salvar"}));
    await waitFor(()=>expect(saved).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[1]?.[0].data.imeiConfirmed).toBe(true);
  });
  it("linha repetida exige confirmação explícita dos IDs retornados", async () => {
    const other = "44444444-4444-4444-8444-444444444444";
    mocks.save
      .mockResolvedValueOnce({ ok: false, duplicateIds: [other], message: "Duplicada" })
      .mockResolvedValueOnce({ ok: true, id: chip.id });
    const saved = vi.fn();
    mount(<ChipFormDialog initial={chip} options={options} onClose={vi.fn()} onSaved={saved} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar chip" }));
    await screen.findByRole("button", { name: "Confirmar linha repetida" });
    expect(saved).not.toHaveBeenCalled();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]?.[0].data.duplicateIds).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar linha repetida" }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[1]?.[0].data.duplicateIds).toEqual([other]);
  });
  it("edição envia revisão e texto, nunca status ou timestamps", async () => {
    mocks.save.mockResolvedValue({ ok: true, id: chip.id });
    mount(<ChipFormDialog initial={chip} options={options} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar chip" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const form = mocks.save.mock.calls[0]?.[0].data.form;
    expect(form).toMatchObject({
      id: chip.id,
      revision: 6,
      msisdn: "000123",
      iccid: "0012345678901234567890",
      imei: "000987",
    });
    expect(form).not.toHaveProperty("status");
    expect(form.activation_date).toBe(chip.activation_date);
    expect(form.activation_deadline_override).toBeNull();
    expect(form).not.toHaveProperty("cancellation_sent_at");
    expect(form).not.toHaveProperty("cancellation_effective_at");
  });
  it("mostra o prazo comercial de São Paulo antes de solicitar reativação", async () => {
    mount(<ChipActionDialog chip={{...chip,status:"cancelado"}} action="chip_reativacao_solicitada"
      onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByText(/72 horas comerciais/)).toBeTruthy();
    expect(await screen.findByText(/07\/01\/2027 10:00/)).toBeTruthy();
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it("não cancelado envia ação própria e revisão somente após confirmação", async () => {
    mocks.action.mockResolvedValue({ id: chip.id });
    mount(
      <ChipActionDialog
        chip={chip}
        action="chip_nao_cancelado"
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(mocks.action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Confirmar$/ }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledTimes(1));
    expect(mocks.action).toHaveBeenCalledWith({
      data: { id: chip.id, revision: 6, action: "chip_nao_cancelado" },
    });
  });
  it("preserva os dados do veículo ao trocar de cliente (o banco já sustenta a operação)", async () => {
    // A proteção antiga existia porque o banco apagava modelo e placa ao desvincular.
    // A migração 20261130000200 resolveu isso: o formulário agora envia o vínculo.
    const linked = { ...chip, client_id: "55555555-5555-4555-8555-555555555555", vehicle_model: "Veículo teste", vehicle_plate: "ABC1D23" };
    mocks.save.mockResolvedValue({ ok: true, id: chip.id });
    mount(<ChipFormDialog initial={linked} options={options} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar chip" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    const chamada = mocks.save.mock.calls[0]![0] as { data: { form: Record<string, unknown> } };
    expect(chamada.data.form["vehicle_model"]).toBe("Veículo teste");
    expect(chamada.data.form["vehicle_plate"]).toBe("ABC1D23");
  });

});

import { ChipIssues } from "@/components/app/ChipIssues";
it("mostra apenas os atalhos pendentes de linhas de clientes ativos", () => {
  const edit = vi.fn();
  const line = { ...chip, status: "ativo" as const, client_id: "cliente", imei: null };
  const view = (row: ChipRow, active = true) => (
    <ChipIssues line={row} active={active} edit={edit} disabled={false} />
  );
  const { rerender } = render(view(line));
  for (const label of ["Mensalidade", "Placa", "IMEI"]) fireEvent.click(screen.getByText(label));
  expect(edit.mock.calls).toEqual([["sale"], ["vehicle_plate"], ["imei"]]);
  rerender(view({ ...line, imei: "123", sale_cents: 1590, vehicle_plate: "ABC1234" }));
  expect(screen.queryByText("Preencher")).toBeNull();
  for (const other of [{ ...line, client_id: null }, { ...line, reseller_id: "loja" }, chip]) {
    rerender(view(other));
    expect(screen.queryByText("Preencher")).toBeNull();
  }
  rerender(view(line, false));
  expect(screen.queryByText("Preencher")).toBeNull();
});
it.each(["vehicle_plate", "imei", "sale"] as const)(
  "abre a edição no campo %s",
  async (focusPrice) => {
    mount(
      <ChipFormDialog
        initial={{ ...chip, status: "ativo" }}
        focusPrice={focusPrice}
        options={options}
        onSaved={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(document.activeElement?.id).toBe("chip-" + focusPrice));
  },
);

it("pula sem gravar e aguarda confirmação e sucesso para avançar", async () => {
  const next = vi.fn(),
    saved = vi.fn(),
    close = vi.fn();
  mocks.save
    .mockRejectedValueOnce(new Error("Falha ao salvar dados"))
    .mockResolvedValueOnce({ ok: false, duplicateIds: ["outro"] })
    .mockResolvedValueOnce({ ok: true, id: chip.id });
  mount(
    <ChipFormDialog
      initial={chip}
      options={options}
      onClose={close}
      onSaved={saved}
      nextChip={next}
    />,
  );
  fireEvent.click(screen.getByText("Pular sem salvar"));
  expect(next).toHaveBeenCalledOnce();
  expect(mocks.save).not.toHaveBeenCalled();
  next.mockClear();
  fireEvent.change(screen.getByLabelText("Placa"), { target: { value: "ABC1234" } });
  fireEvent.click(screen.getByText("Salvar e avançar"));
  await screen.findByText("Falha ao salvar dados");
  expect(next).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salvar e avançar"));
  const confirm = await screen.findByText("Confirmar linha repetida");
  expect(next).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(saved).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
});

it("leva aos campos pendentes do chip ativo e atualiza os atalhos sem gravar", async () => {
  const { customerIdentityFn } = await import("@/lib/api/customers.functions");
  vi.mocked(customerIdentityFn).mockResolvedValueOnce({
    id: chip.id, summary: undefined, active: true, name: "Cliente", document: "123", email: "cliente@example.org",
  });
  mount(
    <ChipFormDialog
      initial={{ ...chip, status: "ativo", client_id: chip.id, imei: "" }}
      options={options}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Preencher Placa" }));
  expect(await screen.findByText("cliente@example.org")).toBeTruthy();
  const plate = screen.getByLabelText("Placa");
  expect(document.activeElement).toBe(plate);
  fireEvent.change(plate, { target: { value: "ABC1234" } });
  expect(screen.queryByRole("button", { name: "Preencher Placa" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Preencher Mensalidade" }));
  expect(document.activeElement?.id).toBe("chip-sale");
  fireEvent.click(screen.getByRole("button", { name: "Preencher IMEI" }));
  expect(document.activeElement?.id).toBe("chip-imei");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("distingue a observação de cancelamento da confirmação", () => {
  mount(<ChipFormDialog initial={{...chip,status:"inativo",cancellation_effective_at:null,notes:"Cancelado na operadora"}} options={options} onClose={vi.fn()} onSaved={vi.fn()}/>);
  expect(screen.getByText(/falta a confirmação/)).toBeTruthy();
  expect(screen.getByRole("button",{name:"Corrigir para cancelada"})).toBeTruthy();
  expect(screen.queryByText("Solicitar reativação")).toBeNull();
});

it("oferece reativação para cancelada", () => {
  mount(<ChipFormDialog initial={{...chip,status:"cancelado"}} options={options} onClose={vi.fn()} onSaved={vi.fn()}/>);
  expect(screen.getByRole("button",{name:"Solicitar reativação"})).toBeTruthy();
  expect(screen.queryByText("Ativar linha")).toBeNull();
});

it("mantém a placa e a revisão ao salvar na ficha integrada",async()=>{
 const lock=vi.fn(), saved=vi.fn();
 mocks.save.mockResolvedValue({ok:true});
 mount(<ChipFormDialog inline={{tab:1,change:vi.fn(),lock}} initial={chip} options={options} onClose={vi.fn()} onSaved={saved}/>);
 fireEvent.change(screen.getByLabelText("Placa"),{target:{value:"ABC1D23"}});
 expect(lock).toHaveBeenLastCalledWith(true);
 fireEvent.click(screen.getByText("Salvar alterações"));
 await waitFor(()=>expect(saved).toHaveBeenCalled());
 expect(mocks.save.mock.calls[0]![0].data.form).toMatchObject({vehicle_plate:"ABC1D23",revision:6,iccid:chip.iccid});
});
