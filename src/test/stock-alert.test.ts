import { describe, it, expect } from "vitest";
import {
  ackStillValid,
  shouldAlert,
  stockAlertMessage,
  stockAckSchema,
  stockSummarySchema,
  supplierStockAlertSchema,
  carrierSaveSchema,
  alertKeySchema,
  alertCountLabel,
  alertsFeedSchema,
  groupAlerts,
  type SupplierStock,
} from "@/lib/supplier-rules";

const base: SupplierStock = {
  id: "11111111-1111-4111-8111-111111111111",
  company_name: "1NCE Plus IoT",
  active: true,
  stock_alert_enabled: true,
  min_stock: 10,
  stock: 10,
  below: true,
  acknowledged: false,
  acknowledged_at: null,
  acknowledged_by_name: null,
  stock_at_ack: null,
};

describe("aviso de estoque baixo", () => {
  it("alerta quando o estoque chega exatamente ao mínimo", () => {
    expect(shouldAlert({ ...base, stock: 10, min_stock: 10 })).toBe(true);
  });

  it("alerta quando o estoque fica abaixo do mínimo", () => {
    expect(shouldAlert({ ...base, stock: 3, min_stock: 10 })).toBe(true);
  });

  it("não alerta com estoque acima do mínimo", () => {
    expect(shouldAlert({ ...base, stock: 11, min_stock: 10 })).toBe(false);
  });

  it("não alerta fornecedor que não ligou o aviso", () => {
    expect(shouldAlert({ ...base, stock_alert_enabled: false, stock: 0 })).toBe(false);
  });

  it("não alerta fornecedor inativo, mesmo com estoque zerado", () => {
    expect(shouldAlert({ ...base, active: false, stock: 0 })).toBe(false);
  });

  it("aceita mínimo zero: alerta só com estoque zerado", () => {
    expect(shouldAlert({ ...base, min_stock: 0, stock: 0 })).toBe(true);
    expect(shouldAlert({ ...base, min_stock: 0, stock: 1 })).toBe(false);
  });

  it("escreve a frase com singular e plural certo", () => {
    expect(stockAlertMessage({ ...base, stock: 1, min_stock: 10 })).toBe(
      "1NCE Plus IoT: 1 chip livre (mínimo 10)",
    );
    expect(stockAlertMessage({ ...base, stock: 4, min_stock: 10 })).toBe(
      "1NCE Plus IoT: 4 chips livres (mínimo 10)",
    );
  });

  it("valida o resumo devolvido pelo banco", () => {
    const d = stockSummarySchema.safeParse({
      suppliers: [base],
      alerts: [base],
      acknowledged: [],
    });
    expect(d.success).toBe(true);
  });

  it("recusa resumo com estoque quebrado", () => {
    const d = stockSummarySchema.safeParse({
      suppliers: [{ ...base, stock: "dez" }],
      alerts: [],
      acknowledged: [],
    });
    expect(d.success).toBe(false);
  });

  it("recusa mínimo negativo ou fracionado", () => {
    const id = base.id;
    expect(
      supplierStockAlertSchema.safeParse({ id, enabled: true, min_stock: -1 }).success,
    ).toBe(false);
    expect(
      supplierStockAlertSchema.safeParse({ id, enabled: true, min_stock: 12.5 }).success,
    ).toBe(false);
    expect(supplierStockAlertSchema.safeParse({ id, enabled: true, min_stock: 0 }).success).toBe(
      true,
    );
  });
});

describe("confirmação de alerta resolvido", () => {
  it("alerta confirmado sai da lista ativa", () => {
    expect(shouldAlert({ ...base, acknowledged: true, stock_at_ack: 10 })).toBe(false);
  });

  it("continua fora do alerta enquanto o estoque não cair", () => {
    expect(ackStillValid({ ...base, acknowledged: true, stock_at_ack: 5, stock: 5 })).toBe(true);
    expect(ackStillValid({ ...base, acknowledged: true, stock_at_ack: 5, stock: 8 })).toBe(true);
  });

  it("a confirmação deixa de valer quando o estoque cai abaixo do confirmado", () => {
    expect(ackStillValid({ ...base, acknowledged: true, stock_at_ack: 5, stock: 4 })).toBe(false);
  });

  it("sem confirmação nada está valendo", () => {
    expect(ackStillValid({ ...base, acknowledged: false, stock_at_ack: 5 })).toBe(false);
  });

  it("confirmação sem o estoque da época não vale", () => {
    expect(ackStillValid({ ...base, acknowledged: true, stock_at_ack: null })).toBe(false);
  });

  it("exige um id válido para confirmar", () => {
    expect(stockAckSchema.safeParse({ id: "nao-e-uuid" }).success).toBe(false);
    expect(stockAckSchema.safeParse({ id: base.id }).success).toBe(true);
  });
});

describe("edição de operadora", () => {
  it("exige nome com pelo menos 2 caracteres", () => {
    expect(carrierSaveSchema.safeParse({ id: null, name: "A" }).success).toBe(false);
    expect(carrierSaveSchema.safeParse({ id: null, name: "  " }).success).toBe(false);
    expect(carrierSaveSchema.safeParse({ id: null, name: "Tim" }).success).toBe(true);
  });

  it("limita o nome a 60 caracteres", () => {
    expect(carrierSaveSchema.safeParse({ id: null, name: "x".repeat(61) }).success).toBe(false);
    expect(carrierSaveSchema.safeParse({ id: null, name: "x".repeat(60) }).success).toBe(true);
  });
});

describe("central de alertas", () => {
  const alerta = {
    key: "estoque:11111111-1111-4111-8111-111111111111",
    kind: "estoque" as const,
    severity: "critico" as const,
    title: "Estoque baixo: 1NCE Plus IoT",
    detail: "Estoque mínimo de 10 chips.",
    href: "/fornecedores",
    when: null,
    stock: 3,
    min_stock: 10,
    acknowledged: false,
    acknowledged_at: null,
    acknowledged_by_name: null,
    context: {},
  };

  it("valida o feed com os quatro tipos de alerta", () => {
    const d = alertsFeedSchema.safeParse({
      alerts: [
        alerta,
        { ...alerta, key: "conferencia:x", kind: "conferencia", severity: "atencao" },
        { ...alerta, key: "ativacao:x", kind: "ativacao", severity: "atencao" },
        { ...alerta, key: "reativacao:x", kind: "reativacao", severity: "atencao" },
      ],
      acknowledged: [],
      counts: { total: 4, critico: 1, estoque: 1, conferencia: 1, ativacao: 1, reativacao: 1 },
    });
    expect(d.success).toBe(true);
  });

  it("recusa tipo de alerta desconhecido", () => {
    const d = alertsFeedSchema.safeParse({
      alerts: [{ ...alerta, kind: "financeiro" }],
      acknowledged: [],
      counts: { total: 1, critico: 1, estoque: 1, conferencia: 0, ativacao: 0, reativacao: 0 },
    });
    expect(d.success).toBe(false);
  });

  it("escreve o texto do contador com singular e plural", () => {
    expect(alertCountLabel(0)).toBe("Nenhum alerta");
    expect(alertCountLabel(1)).toBe("1 alerta pendente");
    expect(alertCountLabel(7)).toBe("7 alertas pendentes");
  });

  it("agrupa por tipo na ordem esperada e ignora grupo vazio", () => {
    const g = groupAlerts([
      { ...alerta, key: "ativacao:1", kind: "ativacao" },
      { ...alerta, key: "estoque:1", kind: "estoque" },
      { ...alerta, key: "estoque:2", kind: "estoque" },
    ] as never);
    expect(g.map((x) => x.kind)).toEqual(["estoque", "ativacao"]);
    expect(g[0]?.items).toHaveLength(2);
    expect(g[1]?.items).toHaveLength(1);
  });

  it("exige chave válida para confirmar", () => {
    expect(alertKeySchema.safeParse({ key: "" }).success).toBe(false);
    expect(alertKeySchema.safeParse({ key: "ab" }).success).toBe(false);
    expect(alertKeySchema.safeParse({ key: "estoque:abc" }).success).toBe(true);
  });
});
