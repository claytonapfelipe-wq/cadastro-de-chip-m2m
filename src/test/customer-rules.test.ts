import { describe, it, expect } from "vitest";
import {
  validDocument,
  normalizeDocument,
  customerSchema,
  assignmentSchema,
} from "@/lib/customer-rules";
describe("clientes e vínculos", () => {
  it("valida CPF e dígitos verificadores", () => {
    expect(validDocument("529.982.247-25")).toBe(true);
    expect(validDocument("52998224724")).toBe(false);
    expect(validDocument("11111111111")).toBe(false);
    expect(validDocument("abc52998224725")).toBe(false);
  });
  it("valida CNPJ e normaliza sem perder zeros", () => {
    expect(validDocument("04.252.011/0001-10")).toBe(true);
    expect(normalizeDocument("04.252.011/0001-10")).toBe("04252011000110");
    expect(validDocument("04252011000111")).toBe(false);
  });
  it("nome, e-mail e telefone obrigatórios", () => {
    const f = { name: "Empresa", document: "52998224725", email: "a@b.com", phone: "11999999999" };
    expect(customerSchema.safeParse(f).success).toBe(true);
    for (const k of ["name", "email", "phone"]) {
      expect(customerSchema.safeParse({ ...f, [k]: "" }).success).toBe(false);
    }
  });
  it("vínculo exige confirmação explícita e versão", () => {
    const d = {
      chip: crypto.randomUUID(),
      revision: 1,
      expected: null,
      customer: crypto.randomUUID(),
      model: "",
      plate: "ABC1D23",
      // linha que já tem valor de venda no cadastro
      currentSale: true,
      confirm: true,
    };
    expect(assignmentSchema.safeParse(d).success).toBe(true);
    expect(assignmentSchema.safeParse({ ...d, confirm: false }).success).toBe(false);
    expect(assignmentSchema.safeParse({ ...d, revision: 0 }).success).toBe(false);
  });
});

import { holderChangeSchema, normalizeLineSearch } from "@/lib/customer-rules";
it("permite vínculo sem motivo e evita vínculo repetido", () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const x = {
    chip: crypto.randomUUID(),
    revision: 1,
    expected: a,
    customer: b,
    reason: "troca de titularidade",
  };
  expect(holderChangeSchema.safeParse(x).success).toBe(true);
  expect(holderChangeSchema.safeParse({ ...x, customer: a }).success).toBe(false);
  expect(holderChangeSchema.safeParse({ ...x, reason: undefined }).success).toBe(true);
  expect(holderChangeSchema.safeParse({ ...x, customer: null }).success).toBe(true);
});
it("normaliza número brasileiro formatado", () => {
  expect(normalizeLineSearch("5541999998888")).toBe("5541999998888");
  expect(normalizeLineSearch("(41) 99999-8888")).toBe("41999998888");
});

import { canChangeChipHolder } from "@/lib/customer-rules";
it("permite alterar vínculo em qualquer situação conhecida", () => {
  for (const status of [
    "em_cancelamento",
    "cancelado",
    "reativacao_solicitada",
    "inativo",
    "ativo",
    "aguardando_ativacao",
  ])
    expect(canChangeChipHolder(status)).toBe(true);
  expect(canChangeChipHolder("desconhecido")).toBe(false);
});

import { normalizeImeiSearch, lineSearchVariants } from "@/lib/customer-rules";
it("normaliza IMEI completo com ou sem separadores", () => {
  expect(normalizeImeiSearch("55-123456-789012-3")).toBe("551234567890123");
  expect(normalizeImeiSearch("551234567890123")).toBe("551234567890123");
  expect(normalizeImeiSearch("1234")).toBeNull();
  expect(normalizeImeiSearch("5512345678901234")).toBeNull();
});
it("preserva ICCID textual e prefixo 55", () => {
  expect(lineSearchVariants("55 123456789012345678")).toEqual(["55123456789012345678"]);
  expect(normalizeLineSearch("00123456789012345678")).toBe("00123456789012345678");
});
it("busca MSISDN com ou sem DDI e formatação", () => {
  expect(lineSearchVariants("(41) 99999-8888")).toEqual(["41999998888", "5541999998888"]);
  expect(lineSearchVariants("+55 (41) 99999-8888")).toEqual(["5541999998888", "41999998888"]);
});

import { validPhone, phoneMask, documentMask } from "@/lib/customer-profile";
it("preserva identificadores e diferencia DDD de prefixo internacional", () => {
  expect(validDocument("12.ABC.345/01DE-35")).toBe(true);
  expect(documentMask("12abc34501de35")).toBe("12.ABC.345/01DE-35");
  expect(phoneMask("5541999991234")).toBe("+55 (41) 99999-1234");
  expect(validPhone("5533331111")).toBe(true);
  expect(validPhone("20999991234")).toBe(false);
});

it("valida o CPF do responsável e o WhatsApp separadamente", () => {
  const client = {
    name: "Cliente",
    document: "04252011000110",
    email: "a@example.org",
    phone: "41999991234",
    cpf_responsavel: "529.982.247-25",
    whatsapp: "+55 (41) 98888-1234",
    pais: "Brasil",
    ponto_referencia: "Praça",
  };
  expect(customerSchema.parse(client)).toMatchObject({
    cpf_responsavel: "52998224725",
    whatsapp: "5541988881234",
    pais: "Brasil",
    ponto_referencia: "Praça",
  });
  for (const cpf_responsavel of ["52998224724", "04252011000110", "11111111111"])
    expect(customerSchema.safeParse({ ...client, cpf_responsavel }).success).toBe(false);
  expect(customerSchema.safeParse({ ...client, whatsapp: "123" }).success).toBe(false);
});
