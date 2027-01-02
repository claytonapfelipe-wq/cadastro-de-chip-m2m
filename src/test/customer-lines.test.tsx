vi.mock("@/lib/api/fleet.functions",()=>({fleetFn:async ({data}:{data:{op:string}})=>data.op==="list"?{admin:false,lines:[]}:[]}));
import {DecisionDialog} from "@/components/app/DecisionDialog";
import { StockAssignment } from "@/components/app/CustomerDialogs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { CustomerLines } from "@/components/app/CustomerLines";
beforeEach(()=>{render(<DecisionDialog/>)});
const api = vi.hoisted(() => ({
  linkedLinesFn: vi.fn(),
  portfolioFn: vi.fn(async()=>({active:true,items:[],cancelled:0,trackers:0})),pricesFn:vi.fn(),
  customerMonthlyTotalFn: vi.fn(),
  saveCustomerFn: vi.fn(),
  assignmentSearchFn: vi.fn(),
  assignChipFn: vi.fn(),
  changeHolderFn: vi.fn(),
  cancelCustomerLineFn: vi.fn(),
  customersFn: vi.fn(),
  imeiEmUsoFn: vi.fn(async () => ({ em_uso: 0 })),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/airtags.functions", () => ({ tagsFn: async () => [], saveTagFn: vi.fn() }));
vi.mock("@/lib/api/customers.functions", () => api);
vi.mock("@/lib/use-edicao", () => ({ useEdicao: () => ({}) }));
vi.mock("@/lib/save-feedback", () => ({ saveFeedback: { success: vi.fn(), error: vi.fn() } }));
const customer = {
  id: "774e297b-26bb-4abf-9901-2b8eea662ffe",
  name: "Ana",
  document: "123",
  active: true,
};
const chip = {
  id: "97222b89-923d-47b6-a55c-713cf91278dd",
  revision: 4,
  status: "ativo",
  iccid: "89555",
  msisdn: "55119999",
  vehicle_model: "Uno",
  vehicle_plate: "ABC1234",
  imei: "123456789012345",
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
async function open(holder: string | null = null) {
  const linked = holder === customer.id;
  const rows = [{ ...chip, client_id: holder, sale_cents: holder ? 2990 : null }];
  api.linkedLinesFn.mockResolvedValue({ rows: linked ? rows : [], total: linked ? 1 : 0 });
  api.assignmentSearchFn.mockResolvedValue({ rows, total: 1 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerLines customer={customer} onSaved={vi.fn()} />
    </QueryClientProvider>,
  );
  if (!linked) fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "89555" } });
  fireEvent.click(
    await screen.findByText(
      linked ? "Gerenciar" : holder ? "Transferir para este cliente" : "Vincular",
    ),
  );
  return screen.getByLabelText(/Mensalidade/);
}
it("valida e envia preço, veículo e vínculo juntos", async () => {
  const field = await open();
  fireEvent.click(screen.getByText("Compra"));
  const save = screen.getByText("Salvar e vincular");
  for (const value of ["", "0", "-1"]) {
    fireEvent.change(field, { target: { value } });
    fireEvent.click(save);
    expect(api.assignChipFn).not.toHaveBeenCalled();
  }
  fireEvent.change(field, { target: { value: "35,00" } });
  fireEvent.click(save);
  expect(screen.getByText(/Vincular a linha 55119999 para Ana/)).toBeTruthy();
  fireEvent.click(screen.getByText("Não"));
  expect(api.assignChipFn).not.toHaveBeenCalled();
  fireEvent.click(save);
  fireEvent.click(screen.getByText("Sim"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: {
        chip: chip.id,
        expected: null,
        revision: 4,
        customer: customer.id,
        model: "Uno",
        plate: "ABC1234",
        imei: chip.imei,
        sale: "35,00",
        plan: expect.objectContaining({ mode: "compra", months: 1 }),
        currentSale: false,
        confirm: true,
      },
    }),
  );
});
it("edita a mensalidade do titular e mantém os dados após erro", async () => {
  const field = await open(customer.id);
  expect((field as HTMLInputElement).value).toBe("29,90");
  api.assignChipFn.mockRejectedValueOnce(new Error("Linha alterada"));
  fireEvent.change(field, { target: { value: "39,90" } });
  fireEvent.click(screen.getByText("Salvar alterações"));
  await screen.findByText("Linha alterada");
  expect((field as HTMLInputElement).value).toBe("39,90");
  expect(api.assignChipFn).toHaveBeenCalledWith({
    data: expect.objectContaining({ sale: "39,90", expected: customer.id, customer: customer.id }),
  });
});
it("transfere para o cliente aberto sem pedir outro destino", async () => {
  const previous = "92e468ca-13be-4608-9648-ec26052aa35f";
  await open(previous);
  fireEvent.click(screen.getByText("Compra"));
  fireEvent.click(screen.getByText("Salvar e transferir"));
  fireEvent.click(screen.getByText("Sim"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: expect.objectContaining({ expected: previous, customer: customer.id }),
    }),
  );
});
it("volta à busca sem gravar", async () => {
  await open();
  fireEvent.click(screen.getByText("Voltar"));
  expect((screen.getByLabelText("Buscar") as HTMLInputElement).value).toBe("89555");
  expect(api.assignChipFn).not.toHaveBeenCalled();
});
it("cadastra cliente durante o vínculo sem perder preço nem vincular antes da confirmação", async () => {
  api.customersFn.mockResolvedValue({ rows: [] });
  api.saveCustomerFn.mockResolvedValue({ id: customer.id });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StockAssignment chip={{ ...chip, client_id: null }} onSaved={vi.fn()} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText(/Mensalidade/), { target: { value: "35,50" } });
  fireEvent.click(screen.getByText("Locação"));
  fireEvent.click(screen.getByText("Cadastrar novo cliente"));
  for (const [label, value] of [
    [/Nome completo|Razão social/, "Ana"],
    [/CPF/, "52998224725"],
    [/E-mail/, "ana@example.com"],
    [/Telefone \/ WhatsApp/, "41999991234"],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByText("Salvar cliente"));
  await waitFor(() => expect(screen.queryByText("Novo cliente")).toBeNull());
  expect(api.assignChipFn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salvar e vincular"));
  fireEvent.click(screen.getByText("Sim"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: expect.objectContaining({ customer: customer.id, expected: null, sale: "35,50" }),
    }),
  );
});
it("pagina destinos no estoque e volta à primeira página ao buscar CPF formatado", async () => {
  api.customersFn.mockResolvedValue({ rows: [customer], pageSize: 25, total: 26 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StockAssignment chip={{ ...chip, client_id: null }} onSaved={vi.fn()} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Próxima"));
  await waitFor(() =>
    expect(api.customersFn).toHaveBeenCalledWith({
      data: { q: "", page: 1, status: "ativos" },
    }),
  );
  fireEvent.change(screen.getByLabelText("Buscar cliente de destino"), {
    target: { value: "529.982.247-25" },
  });
  await waitFor(() =>
    expect(api.customersFn).toHaveBeenCalledWith({
      data: { q: "52998224725", page: 0, status: "ativos" },
    }),
  );
  expect(api.assignChipFn).not.toHaveBeenCalled();
});

import { CustomerForm } from "@/components/app/CustomerDialogs";
it("consulta CEP, salva e abre os vínculos do novo cliente", async () => {
  api.saveCustomerFn.mockResolvedValue({ id: customer.id });
  api.linkedLinesFn.mockResolvedValue({ rows: [], total: 0 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ localidade: "Araucária", uf: "PR" }) })),
  );
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CustomerForm allowLink initial={null} onClose={vi.fn()} onSaved={vi.fn()} />
      </QueryClientProvider>,
    );
    for (const [label, value] of [
      [/Nome completo|Razão social/, "Ana"],
      [/CPF/, "52998224725"],
      [/E-mail/, "ana@example.com"],
      [/Telefone \/ WhatsApp/, "41999991234"],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.change(screen.getByLabelText("CEP"), { target: { value: "83700000" } });
    await screen.findByDisplayValue("Araucária");
    expect(screen.getByDisplayValue("Brasil")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Ponto de referência"), { target: { value: "Praça" } });
    fireEvent.change(screen.getByLabelText(/Telefone \/ WhatsApp/), {
      target: { value: "41988881234" },
    });
    expect(screen.getByText("Abrir WhatsApp").getAttribute("href")).toBe(
      "https://wa.me/5541988881234",
    );
    expect(screen.queryByLabelText("E-mail financeiro")).toBeNull();
    expect(screen.queryByLabelText("RG")).toBeNull();
    fireEvent.change(screen.getByLabelText(/Telefone secundário/), {
      target: { value: "41999991234" },
    });
    fireEvent.change(screen.getByLabelText("Observações"), { target: { value: "Portão lateral" } });
    fireEvent.click(screen.getByText("Salvar e vincular chip"));
    await screen.findByText("Veículos e linhas");
    expect(api.saveCustomerFn).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cidade: "Araucária",
        uf: "PR",
        phone: "(41) 98888-1234",
        whatsapp: "(41) 98888-1234",
        telefone_secundario: "(41) 99999-1234",
        observacoes: "Portão lateral",
      }),
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

function companyForm() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerForm initial={null} onClose={vi.fn()} onSaved={vi.fn()} />
    </QueryClientProvider>,
  );
  const input = screen.getByLabelText(/CPF .*CNPJ/);
  fireEvent.change(input, { target: { value: "52998224725" } });
  expect(screen.queryByText("Consultar CNPJ")).toBeNull();
  fireEvent.change(input, { target: { value: "04252011000110" } });
}
const companyData = {
  cnpj: "04252011000110",
  razao_social: "Empresa exemplo",
  nome_fantasia: "Loja",
  data_inicio_atividade: "2000-01-02",
  cep: "83700000",
  municipio: "Araucária",
  uf: "PR",
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "TESTE",
  numero: "5",
  descricao_situacao_cadastral: "ATIVA",
};
it("consulta o CNPJ sob demanda, preserva a razão social e aguarda o salvamento", async () => {
  const lookup = vi.fn(async () => Response.json(companyData));
  vi.stubGlobal("fetch", lookup);
  try {
    companyForm();
    fireEvent.change(screen.getByLabelText(/Nome completo|Razão social/), {
      target: { value: "Nome mantido" },
    });
    expect(lookup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Consultar CNPJ"));
    await screen.findByText(/Situação cadastral · ATIVA/);
    fireEvent.click(screen.getByText("Preencher campos vazios"));
    expect(screen.getByDisplayValue("Nome mantido")).toBeTruthy();
    for (const value of ["Loja", "2000-01-02", "83700-000", "RUA TESTE", "Araucária", "PR"])
      expect(screen.getByDisplayValue(value)).toBeTruthy();
    expect(api.saveCustomerFn).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
it("evita mesclar endereços e descarta a consulta ao trocar documento", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(companyData)),
  );
  try {
    companyForm();
    fireEvent.change(screen.getByLabelText("Cidade"), { target: { value: "Curitiba" } });
    fireEvent.click(screen.getByText("Consultar CNPJ"));
    await screen.findByText(/endereço consultado diverge/);
    fireEvent.click(screen.getByText("Preencher campos vazios"));
    expect((screen.getByLabelText("CEP") as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByText("Consultar CNPJ"));
    await screen.findByText(/endereço consultado diverge/);
    fireEvent.change(screen.getByLabelText(/CPF .*CNPJ/), { target: { value: "52998224725" } });
    expect(screen.queryByText("Preencher campos vazios")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
it("mantém cadastro manual quando o serviço limita consultas", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 429 })),
  );
  try {
    companyForm();
    fireEvent.click(screen.getByText("Consultar CNPJ"));
    await screen.findByText(/Limite de consultas/);
    expect(screen.queryByText("Preencher campos vazios")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("abre a correção de endereço no campo solicitado pela revisão", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerForm focusField="numero" initial={null} onClose={vi.fn()} onSaved={vi.fn()} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Número")));
});

it("pula sem gravar e só avança uma alteração depois de salvar com sucesso", async () => {
  const next = vi.fn(),
    close = vi.fn(),
    saved = vi.fn();
  api.linkedLinesFn.mockResolvedValue({ rows: [], total: 0 });
  api.saveCustomerFn
    .mockRejectedValueOnce(new Error("Cadastro alterado"))
    .mockResolvedValueOnce({ id: customer.id });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerForm
        initial={{
          ...customer,
          revision: 1,
          chip_count: 0,
          document: "52998224725",
          phone: "41999991234",
          email: "ana@example.com",
        }}
        onSaved={saved}
        onClose={close}
        nextCustomer={next}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "1" } });
  fireEvent.click(screen.getByText("Pular sem salvar"));
  expect(next).toHaveBeenCalledOnce();
  expect(api.saveCustomerFn).not.toHaveBeenCalled();
  next.mockClear();
  fireEvent.change(screen.getByLabelText("Número"), { target: { value: "123" } });
  fireEvent.click(screen.getByText("Salvar e avançar"));
  await screen.findByText("Cadastro alterado");
  expect(next).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salvar e avançar"));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(saved).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
});

it.each([
  ["Placa", "vehicle-plate"],
  ["Mensalidade", "chip-sale"],
  ["IMEI", "chip-imei"],
])("abre a pendência de %s apenas na linha ativa sem alterar o vínculo", async (label, id) => {
  const row = {
    ...chip,
    client_id: customer.id,
    vehicle_plate: null,
    imei: null,
    sale_cents: null,
  };
  api.linkedLinesFn.mockResolvedValue({
    rows: [row, { ...row, id: "outra", status: "cancelado" }],
    total: 2,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerLines customer={customer} onSaved={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Preencher " + label + " da linha " + chip.msisdn }),
  );
  await waitFor(() => expect(document.activeElement?.id).toBe(id));
  expect(api.assignChipFn).not.toHaveBeenCalled();
});

it("exige modalidade e envia o valor integral do trimestre com vencimento independente", async () => {
  api.assignChipFn.mockResolvedValue({ ok: true });
  fireEvent.change(await open(), { target: { value: "45" } });
  fireEvent.click(screen.getByText("Salvar e vincular"));
  expect(api.assignChipFn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Locação"));
  expect(screen.getByText(/Solicitar devolução/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Periodicidade"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText(/Valor do trimestre/), { target: { value: "135" } });
  fireEvent.change(screen.getByLabelText("Ativação do plano"), { target: { value: "2027-01-20" } });
  fireEvent.change(screen.getByLabelText("Primeiro vencimento"), {
    target: { value: "2027-04-20" },
  });
  expect(screen.getByText(/45,00/)).toBeTruthy();
  fireEvent.click(screen.getByText("Salvar e vincular"));
  fireEvent.click(screen.getByText("Sim"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sale: "135",
        plan: { mode: "locacao", months: 3, start: "2027-01-20", due: "2027-04-20" },
      }),
    }),
  );
});

import { ReviewCustomerLines } from "@/components/app/ReviewCustomerLines";
it("exige decisão por linha e perde a confirmação quando a revisão muda", async () => {
  const qc = new QueryClient();
  const confirm = vi.fn();
  const row = { ...chip, tracker_mode: "locacao", client_id: customer.id };
  api.linkedLinesFn.mockResolvedValue({ rows: [row], total: 1 });
  render(
    <QueryClientProvider client={qc}>
      <ReviewCustomerLines
        customer={customer}
        refresh={vi.fn()}
        confirm={confirm}
        disabled={false}
      />
    </QueryClientProvider>,
  );
  const save = (await screen.findByText("Confirmar inativação")) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(screen.getByText(/solicite a devolução/)).toBeTruthy();
  fireEvent.click(screen.getByText("Manter ativa e vinculada"));
  expect(save.disabled).toBe(false);
  api.linkedLinesFn.mockResolvedValue({ rows: [{ ...row, revision: 5 }], total: 1 });
  await qc.invalidateQueries();
  await waitFor(() => expect(save.disabled).toBe(true));
  expect(confirm).not.toHaveBeenCalled();
});

it("exige motivo e usa a operação única de cancelamento sem soltar a linha antes", async () => {
  api.linkedLinesFn.mockResolvedValue({ rows: [{ ...chip, client_id: customer.id }], total: 1 });
  api.cancelCustomerLineFn.mockRejectedValueOnce(new Error("Pedido recusado"));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewCustomerLines
        customer={customer}
        refresh={vi.fn()}
        confirm={vi.fn()}
        disabled={false}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Enviar para cancelamento"));
  const button = screen.getByText("Confirmar pedido") as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Motivo obrigatório"), {
    target: { value: "Veículo vendido" },
  });
  fireEvent.click(button);
  await screen.findByText("Pedido recusado");
  expect(api.changeHolderFn).not.toHaveBeenCalled();
  expect(api.cancelCustomerLineFn).toHaveBeenCalledWith({
    data: { chip: chip.id, customer: customer.id, revision: 4, reason: "Veículo vendido" },
  });
});

it("permite completar apenas o modelo do rastreador em um vínculo antigo", async () => {
  api.assignChipFn.mockResolvedValue({ ok: true });
  await open(customer.id);
  expect((screen.getByLabelText("Data de instalação") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("Modelo do rastreador"), { target: { value: " J16 " } });
  fireEvent.click(screen.getByText("Salvar alterações"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: expect.objectContaining({
        model: "Uno",
        sale: "29,90",
        installation: { trackerModel: "J16" },
      }),
    }),
  );
});

it("exibe a instalação, permite apagar o técnico e preserva os demais dados", async () => {
  const row = {
    ...chip,
    client_id: customer.id,
    sale_cents: 3500,
    tracker_model: "J16",
    installation_date: "2021-02-09",
    installation_technician: "Técnico teste",
  };
  api.linkedLinesFn.mockResolvedValue({ rows: [row], total: 1 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerLines customer={customer} onSaved={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByText(/Rastreador J16/);
  fireEvent.click(screen.getByText("Gerenciar"));
  const tech = screen.getByLabelText("Técnico responsável pela instalação") as HTMLInputElement;
  expect(tech.value).toBe("Técnico teste");
  fireEvent.change(tech, { target: { value: "" } });
  fireEvent.click(screen.getByText("Salvar alterações"));
  await waitFor(() =>
    expect(api.assignChipFn).toHaveBeenCalledWith({
      data: expect.objectContaining({ installation: { trackerModel: "J16", date: "2021-02-09" } }),
    }),
  );
});

it("preserva o WhatsApp distinto e os dados antigos ao editar o endereço", async () => {
  api.linkedLinesFn.mockResolvedValue({ rows: [], total: 0 });
  api.saveCustomerFn.mockResolvedValue({ id: customer.id });
  const initial = {
    ...customer,
    revision: 1,
    chip_count: 0,
    document: "52998224725",
    phone: "41999991234",
    whatsapp: "41988881234",
    email: "ana@example.com",
    email_financeiro: "f@example.com",
    codigo_externo: "78",
    rg_ie: "12345",
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomerForm initial={initial} onSaved={vi.fn()} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("link", { name: /Abrir WhatsApp/ }).getAttribute("href")).toBe(
    "https://wa.me/5541988881234",
  );
  fireEvent.change(screen.getByLabelText("Endereço"), { target: { value: "Rua Teste" } });
  fireEvent.click(screen.getByText("Salvar cliente"));
  await waitFor(() =>
    expect(api.saveCustomerFn).toHaveBeenCalledWith({
      data: expect.objectContaining({
        logradouro: "Rua Teste",
        phone: "(41) 99999-1234",
        whatsapp: "(41) 98888-1234",
        email_financeiro: "f@example.com",
        codigo_externo: "78",
        rg_ie: "12345",
      }),
    }),
  );
});

it("exclui linhas canceladas do equivalente mensal ativo", async () => {
  const line = {...chip,client_id:customer.id,sale_cents:3500};
  api.linkedLinesFn.mockResolvedValue({rows:[line,{...line,id:"2",status:"cancelado"}],total:2});
  render(<QueryClientProvider client={new QueryClient()}>
    <CustomerLines customer={customer} onSaved={vi.fn()} />
  </QueryClientProvider>);
  expect(await screen.findByText(/Sem cobrança recorrente/)).toBeTruthy();
  expect(screen.getByText(/Equivalente mensal ativo/).textContent).toContain("35,00");
});

import { CustomerPortfolio } from "@/components/app/CustomerPortfolio";
it("exige conferência e salva o preço trimestral sem descontar duas vezes",async()=>{
 const id="eca2b542-1f22-44a1-8249-2b4ac3b39d37"
 api.portfolioFn.mockResolvedValueOnce({active:true,trackers:1,cancelled:0,items:[{kind:"chip",id,revision:2,label:"Linha teste",months:1,net:3500,due:null,gross:null,started:null}] as never[]})
 render(<QueryClientProvider client={new QueryClient()}><CustomerPortfolio id={id} name="Teste"/></QueryClientProvider>)
 fireEvent.click(await screen.findByText("Ajustar plano e desconto"))
 fireEvent.click(screen.getByText("Escolher itens e valores personalizados"))
 fireEvent.click(screen.getByLabelText("Linha teste"))
 fireEvent.change(screen.getByLabelText(/Periodicidade/),{target:{value:"3"}})
 fireEvent.change(screen.getByLabelText("Próximo vencimento"),{target:{value:"2030-01-15"}})
 fireEvent.change(screen.getByLabelText("Preço do período de Linha teste"),{target:{value:"105"}})
 fireEvent.change(screen.getByLabelText("Desconto total do período (R$)"),{target:{value:"5,25"}})
 fireEvent.click(screen.getByText("Conferir valores"))
 expect(api.pricesFn).not.toHaveBeenCalled()
 expect(screen.getByText(/Total do ciclo a cobrar.*99,75/)).toBeTruthy()
 fireEvent.click(screen.getByText("Confirmar e salvar"))
 await waitFor(()=>expect(api.pricesFn).toHaveBeenCalledWith({data:expect.objectContaining({months:3,discount:525,percent:false,items:[{kind:"chip",id,revision:2,gross:10500}]})}))
})

it("soma os ciclos exatos por veículo sem reajustar a AirTag",async()=>{
 const id=customer.id;
 const items=[customer.id,chip.id,"92e468ca-13be-4608-9648-ec26052aa35f"].map((key,index)=>({
  id:key,kind:index===2?"tag":"chip",revision:1,label:key,months:1,net:990,due:null,gross:null,started:null
 }));
 api.portfolioFn.mockResolvedValueOnce({active:true,trackers:2,cancelled:0,items:items as never[]});
 render(<QueryClientProvider client={new QueryClient()}><CustomerPortfolio id={id} name="Ana"/></QueryClientProvider>);
 fireEvent.click(await screen.findByText("Aplicar tabela aos veículos"));
 for (const [period,total] of [["1","70,00"],["3","190,00"],["6","380,00"],["12","720,00"]]) {
   fireEvent.change(screen.getByLabelText(/Periodicidade/),{target:{value:period}});
   expect(screen.getByText(/Total do ciclo/).textContent).toContain(total);
 }
 fireEvent.change(screen.getByLabelText("Próximo vencimento"),{target:{value:"2030-01-15"}});
 fireEvent.click(screen.getByText("Conferir valores"));
 fireEvent.click(screen.getByText("Confirmar e salvar"));
 await waitFor(()=>expect(api.pricesFn).toHaveBeenCalledWith({data:expect.objectContaining({months:12,items:items.slice(0,2).map(i=>({id:i.id,revision:1,kind:"chip",gross:36000}))})}));
});

import { LineAlerts } from "@/components/app/LineAlerts";
it.each(["mode","sale"])("abre o campo certo sem alterar a linha ao revisar %s",async field=>{
 api.linkedLinesFn.mockResolvedValue({rows:[{...chip,client_id:customer.id,sale_cents:2990}, {...chip,id:"inactive",status:"cancelado"}],total:2});
 render(<QueryClientProvider client={new QueryClient()}>
  <LineAlerts customer={customer} chipId={chip.id} refresh={vi.fn()}/>
 </QueryClientProvider>);
 fireEvent.click(await screen.findByText(field==="mode"?/Clique aqui para informar se/:/Clique aqui para editar o valor/));
 await waitFor(()=>expect(document.activeElement?.id).toBe("chip-"+field));
 expect(api.linkedLinesFn).toHaveBeenCalledWith({data:{id:customer.id,page:0,chipId:chip.id}});
 expect(api.assignChipFn).not.toHaveBeenCalled();
});
it("localiza a linha ativa de cliente inativo na segunda página",async()=>{
 const view=vi.fn();
 api.linkedLinesFn.mockResolvedValueOnce({rows:[{...chip,status:"cancelado"}],total:26}).mockResolvedValueOnce({rows:[{...chip,client_id:customer.id}],total:26});
 render(<QueryClientProvider client={new QueryClient()}><LineAlerts customer={{...customer,active:false}} view={view} refresh={vi.fn()}/></QueryClientProvider>);
 fireEvent.click(await screen.findByText(/Clique aqui para revisar a transferência/));
 expect(view).toHaveBeenCalledWith(chip.id,1);
});

import {VehicleCharge} from "@/components/app/VehicleCharge";
it("soma somente o mesmo ciclo e substitui a linha editada uma vez",async()=>{
 const items=[chip.id,customer.id,"tag","anual"].map((id,index)=>({id,kind:index===2?"tag":"chip",months:index===3?12:3,net:9500}));
 api.portfolioFn.mockResolvedValueOnce({active:true,trackers:3,cancelled:0,items:items as never[]});
 render(<QueryClientProvider client={new QueryClient()}><VehicleCharge customer={customer.id} chip={chip.id} months={3} cents={9000}/></QueryClientProvider>);
 expect(await screen.findByText(/Total a cobrar no período.*185,00/)).toBeTruthy();
});
it("recalcula ao desmarcar veículos e descontar uma vez em reais",async()=>{
 const items=[customer.id,chip.id].map((id,index)=>({id,label:"Carro "+index,kind:"chip",months:1,net:3500,revision:1,due:null,gross:null,started:null}));
 api.portfolioFn.mockResolvedValueOnce({active:true,trackers:2,cancelled:0,items:items as never[]});
 render(<QueryClientProvider client={new QueryClient()}><CustomerPortfolio id={customer.id} name="Ana"/></QueryClientProvider>);
 fireEvent.click(await screen.findByText("Aplicar tabela aos veículos"));
 fireEvent.change(screen.getByLabelText("Desconto total do período (R$)"),{target:{value:"5,50"}});
 expect(screen.getByText(/Total do ciclo.*64,50/)).toBeTruthy();
 fireEvent.click(screen.getByLabelText("Carro 1"));
 expect(screen.getByText(/Total do ciclo.*29,50/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText("Preço por veículo no período (R$)"),{target:{value:"40"}});
 expect(screen.getByText(/Total do ciclo.*34,50/)).toBeTruthy();
});
