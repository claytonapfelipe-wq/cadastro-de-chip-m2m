import { describe, it, expect } from "vitest";
import {
  ackStillValid,
  shouldAlert,
  stockAlertMessage,
  stockAckSchema,
  stockSummarySchema,
  supplierStockAlertSchema,
  carrierSaveSchema,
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
