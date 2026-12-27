import { describe, expect, it } from "vitest";
import {
  ACTIVATION_DAYS,
  ALERT_DAYS,
  activationDeadline,
  graceState,
  normalizeIccid,
  allowedActions,
  canExecuteChipAction,
  chipFormSchema,
  chipSaveSchema,
  chipActionSchema,
  CHIP_LABELS,
  CHIP_STATUS,
} from "@/lib/chip-rules";
import { can } from "@/lib/user-rules";

describe("regras de chips M2M", () => {
  it("ICCID é texto normalizado e mantém zeros e precisão", () => {
    expect(normalizeIccid("  ' 0012345678901234567890  ")).toBe("0012345678901234567890");
  });
  it("limite é compra mais 90 dias corridos", () => {
    expect(ACTIVATION_DAYS).toBe(90);
    expect(activationDeadline("2026-01-01")).toBe("2026-04-01");
    expect(activationDeadline("2024-02-01")).toBe("2024-05-01");
  });
  it("alerta padrão de 7 dias inclui exatamente o limite", () => {
    expect(ALERT_DAYS).toBe(7);
    expect(graceState("2026-01-01", "2026-03-25")).toBe("proxima");
    expect(graceState("2026-01-01", "2026-03-24")).toBe("no_prazo");
    expect(graceState("2026-01-01", "2026-04-01")).toBe("proxima");
    expect(graceState("2026-01-01", "2026-04-02")).toBe("vencida");
    expect(graceState("2026-01-01", "2026-03-30", 1)).toBe("no_prazo");
  });
  it("confirmar ou negar cancelamento somente em cancelamento", () => {
    expect(allowedActions("em_cancelamento")).toEqual(["chip_cancelado", "chip_nao_cancelado"]);
    for (const s of ["ativo", "aguardando_ativacao", "cancelado"] as const)
      expect(allowedActions(s)).not.toContain("chip_cancelado");
  });
  it("reativar somente cancelado; ativar somente aguardando", () => {
    expect(allowedActions("cancelado")).toEqual(["chip_reativacao_solicitada", "chip_inativado"]);
    expect(allowedActions("reativacao_solicitada")).toEqual(["chip_reativado"]);
    expect(allowedActions("cancelado")).not.toContain("chip_reativado");
    expect(allowedActions("aguardando_ativacao")).toContain("chip_ativado");
    expect(allowedActions("ativo")).not.toContain("chip_reativado");
  });
  it("edição genérica não aceita status, datas de eventos ou cliente", () => {
    const f = {
      iccid: "001234",
      msisdn: "000123",
      carrier_id: crypto.randomUUID(),
      supplier_id: crypto.randomUUID(),
      purchase_date: "2026-01-01",
    };
    expect(chipFormSchema.parse(f).msisdn).toBe("000123");
    for (const extra of [
      { status: "ativo" },
      { activation_date: "2026-02-30" },
      { client_id: crypto.randomUUID() },
    ])
      expect(chipFormSchema.safeParse({ ...f, ...extra }).success).toBe(false);
    expect(chipFormSchema.safeParse({ ...f, iccid: 1234 }).success).toBe(false);
    expect(chipFormSchema.safeParse({ ...f, purchase_date: "2026-02-30" }).success).toBe(false);
  });
  it("ativação e reativação exigem data", () => {
    for (const action of ["chip_ativado", "chip_reativado"] as const)
      expect(
        chipActionSchema.safeParse({ id: crypto.randomUUID(), revision: 1, action }).success,
      ).toBe(false);
  });
  it("ambos perfis têm operação de chips, não auditoria global para colaborador", () => {
    expect(can("administrador", "chips.editar")).toBe(true);
    expect(can("colaborador", "chips.editar")).toBe(true);
    expect(can("colaborador", "auditoria.ler")).toBe(false);
    expect(can(null, "chips.editar")).toBe(false);
  });
});

it("pedido de reativação não exige data manual; confirmação exige data",()=>{const id=crypto.randomUUID();expect(chipActionSchema.safeParse({id,revision:1,action:"chip_reativacao_solicitada"}).success).toBe(true);expect(chipActionSchema.safeParse({id,revision:2,action:"chip_reativado",activation_date:"2026-11-29"}).success).toBe(true);});

it("aceita limite manual, ativação retroativa e veículo sem cliente",()=>{const f={iccid:"000123",carrier_id:crypto.randomUUID(),supplier_id:crypto.randomUUID(),purchase_date:"2026-01-01",activation_date:"2016-01-01",activation_deadline_override:"2026-01-15",vehicle_model:"Teste",vehicle_plate:"ABC1D23"};expect(chipFormSchema.parse(f)).toMatchObject(f);});

it("inativação não exige data; inativo pode ser recuperado e descartado é terminal",()=>{
  expect(allowedActions("ativo")).toContain("chip_inativado");
  expect(allowedActions("inativo")).toEqual([
    "chip_ativado", "chip_reativacao_solicitada", "chip_cancelamento_enviado", "chip_descartado"
  ]);
  expect(chipActionSchema.safeParse({id:crypto.randomUUID(),revision:1,action:"chip_inativado"}).success).toBe(true);
});

it("inativo sem cancelamento pode ativar ou enviar para cancelamento",()=>{
  const chip={status:"inativo" as const,cancellation_effective_at:null};
  expect(canExecuteChipAction(chip,"chip_ativado")).toBe(true);
  expect(canExecuteChipAction(chip,"chip_cancelamento_enviado")).toBe(true);
  expect(canExecuteChipAction(chip,"chip_reativacao_solicitada")).toBe(false);
});

it("inativo com cancelamento efetivado deve solicitar reativação",()=>{
  const chip={status:"inativo" as const,cancellation_effective_at:"2026-10-01T12:00:00Z"};
  expect(canExecuteChipAction(chip,"chip_ativado")).toBe(false);
  expect(canExecuteChipAction(chip,"chip_reativacao_solicitada")).toBe(true);
  expect(canExecuteChipAction(chip,"chip_cancelamento_enviado")).toBe(false);
});

it("somente descarte é terminal na máquina de estados",()=>{
  expect(allowedActions("descartado")).toEqual([]);
  for(const status of CHIP_STATUS.filter(s=>s!=="descartado")){
    expect(allowedActions(status).length).toBeGreaterThan(0);
  }
});

it("descartado é o fim: nenhuma ação depois dele",()=>{
  expect(allowedActions("descartado")).toEqual([]);
  expect(CHIP_LABELS.descartado).toBe("Descartados");
  expect(CHIP_STATUS).toContain("descartado");
});

/* Exports da plataforma Arya (Rastro Alerta e Arya Hinova) embrulham os
 * identificadores no formato de proteção do Excel. O embrulho não faz parte
 * do dado: sem removê-lo a importação recusa a linha inteira. */
it("aceita ICCID e linha no formato de proteção do Excel dos painéis Arya", () => {
  expect(normalizeIccid('="8955680000000011050"')).toBe("8955680000000011050");
  expect(normalizeIccid('="\'5515911285350"')).toBe("5515911285350");
  expect(normalizeIccid('="869671079589535"')).toBe("869671079589535");
});

it("não altera identificador que já está limpo", () => {
  expect(normalizeIccid("89551082157039418384")).toBe("89551082157039418384");
  expect(normalizeIccid("5515911285350")).toBe("5515911285350");
});

it("o ICCID embrulhado passa na validação do formulário", () => {
  const f = {
    iccid: '="8955680000000011050"',
    carrier_id: crypto.randomUUID(),
    supplier_id: crypto.randomUUID(),
    purchase_date: "2026-01-01",
  };
  expect(chipFormSchema.parse(f).iccid).toBe("8955680000000011050");
});

/* Data de compra e de ativação são opcionais (decisão do dono, 07/12/2026):
 * há chips antigos sem data conhecida, e travar o cadastro por causa disso
 * impediria de subir a base. O que continua recusado é data futura. */
describe("datas opcionais no chip", () => {
  const base = {
    iccid: "895500000000001",
    carrier_id: crypto.randomUUID(),
    supplier_id: crypto.randomUUID(),
  };

  it("cadastra chip sem data de compra e sem data de ativação", () => {
    expect(chipFormSchema.safeParse(base).success).toBe(true);
  });

  it("aceita data de compra nula explicitamente", () => {
    expect(chipFormSchema.safeParse({ ...base, purchase_date: null }).success).toBe(true);
  });

  it("aceita compra sem ativação e ativação sem compra", () => {
    expect(chipFormSchema.safeParse({ ...base, purchase_date: "2015-03-10" }).success).toBe(true);
    expect(chipFormSchema.safeParse({ ...base, activation_date: "2015-03-12" }).success).toBe(true);
  });

  it("continua recusando data de compra no futuro", () => {
    const future = new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10);
    expect(chipFormSchema.safeParse({ ...base, purchase_date: future }).success).toBe(false);
  });

  it("continua recusando data de ativação no futuro", () => {
    const future = new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10);
    expect(chipFormSchema.safeParse({ ...base, activation_date: future }).success).toBe(false);
  });
});

describe("aviso de IMEI já utilizado",()=>{
  const form={
    iccid:"89550531120043334483",
    imei:"864893030083235",
    carrier_id:"550e8400-e29b-41d4-a716-446655440000",
    supplier_id:"550e8400-e29b-41d4-a716-446655440001",
    msisdn:"", purchase_date:null,
  };
  it("exige mensalidade para vincular ou transferir e permite estoque sem preço", () => {
    for (const expected of [null, form.supplier_id]) {
      const holder = { expected, customer: form.carrier_id };
      for (const sale_cents of [undefined, null, 0]) {
        expect(chipSaveSchema.safeParse({ form: { ...form, sale_cents }, holder }).success).toBe(false);
      }
      expect(chipSaveSchema.safeParse({ form: { ...form, sale_cents: 1 }, holder }).success).toBe(true);
      expect(chipSaveSchema.safeParse({ form, holder: { expected, customer: null } }).success).toBe(true);
    }
  });
  it("confirmação de IMEI repetido é falsa por padrão",()=>{
    const parsed=chipSaveSchema.parse({form,duplicateIds:[]});
    expect(parsed.imeiConfirmed).toBe(false);
  });
  it("aceita confirmação explícita sem alterar as regras do ICCID",()=>{
    expect(chipSaveSchema.parse({form,imeiConfirmed:true}).imeiConfirmed).toBe(true);
    expect(chipSaveSchema.safeParse({form:{...form,iccid:123},imeiConfirmed:true}).success).toBe(false);
  });
  it("rejeita valor de confirmação que não seja booleano",()=>{
    expect(chipSaveSchema.safeParse({form,imeiConfirmed:"sim"}).success).toBe(false);
  });
});
