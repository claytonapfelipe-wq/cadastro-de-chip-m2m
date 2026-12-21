import { describe, expect, it } from "vitest";
import {
  MOTIVOS_CANCELAMENTO,
  cancelamentoMotivoSchema,
  formatarJustificativaCancelamento,
} from "@/lib/cancellation-reasons";

describe("motivo obrigatório de cancelamento", () => {
  it("oferece os cinco motivos predefinidos e opção livre", () => {
    expect(MOTIVOS_CANCELAMENTO).toHaveLength(6);
    expect(MOTIVOS_CANCELAMENTO).toContain("Troca de equipamento para 4G");
    expect(MOTIVOS_CANCELAMENTO).toContain("Outro motivo");
  });
  it("não aceita motivo vazio", () => {
    expect(cancelamentoMotivoSchema.safeParse({ reason: "" }).success).toBe(false);
  });
  it("obriga descrição para outro motivo", () => {
    expect(cancelamentoMotivoSchema.safeParse({ reason: "Outro motivo", custom_reason: "   " }).success).toBe(false);
  });
  it("registra motivo, mesmo sem observação", () => {
    expect(formatarJustificativaCancelamento({ reason: "Cliente vendeu o carro" }))
      .toBe("Motivo: Cliente vendeu o carro");
  });
  it("preserva observação adicional e personalização", () => {
    expect(formatarJustificativaCancelamento({
      reason: "Outro motivo", custom_reason: "  Mudança de fornecedor  ", note: "  Solicitado pelo cliente  ",
    })).toBe("Motivo: Mudança de fornecedor\nObservação: Solicitado pelo cliente");
  });
  it("impede que quebra de linha altere o campo do motivo", () => {
    expect(formatarJustificativaCancelamento({ reason: "Outro motivo", custom_reason: "Outra causa\nurgente" }))
      .toBe("Motivo: Outra causa urgente");
  });
});
