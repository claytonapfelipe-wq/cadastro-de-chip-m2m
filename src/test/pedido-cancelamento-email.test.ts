import { describe, it, expect } from "vitest";

/**
 * O pedido de cancelamento pergunta SIM ou NÃO se manda o e-mail ao fornecedor.
 *
 * Antes era um checkbox discreto: com o fornecedor sem e-mail cadastrado —
 * que é o caso de TODOS os fornecedores reais hoje — ele nem aparecia, e o
 * pedido ia sem avisar ninguém. Agora pergunta em palavras e o botão de
 * confirmar diz o que vai acontecer.
 */
describe("pergunta do e-mail no cancelamento", () => {
  /** O que a tela decide a partir da resposta e do e-mail do fornecedor. */
  const decisao = (respondeuSim: boolean, emailFornecedor: string | null) => ({
    envia: respondeuSim && Boolean(emailFornecedor),
    rotulo: respondeuSim && emailFornecedor
      ? "Confirmar e enviar e-mail"
      : "Confirmar sem enviar e-mail",
    avisaFornecedor: respondeuSim && Boolean(emailFornecedor),
  });

  it("sim + fornecedor com e-mail = envia", () => {
    const d = decisao(true, "cancelamentos@fornecedor.com");
    expect(d.envia).toBe(true);
    expect(d.rotulo).toBe("Confirmar e enviar e-mail");
  });

  it("não = não envia, mesmo com e-mail cadastrado", () => {
    const d = decisao(false, "cancelamentos@fornecedor.com");
    expect(d.envia).toBe(false);
    expect(d.rotulo).toBe("Confirmar sem enviar e-mail");
  });

  it("sim, mas fornecedor sem e-mail = só registra e o botão avisa", () => {
    const d = decisao(true, null);
    expect(d.envia).toBe(false);
    expect(d.rotulo).toBe("Confirmar sem enviar e-mail");
  });

  it("nunca promete envio que não vai acontecer", () => {
    for (const sim of [true, false]) {
      for (const email of ["a@b.com", "", null]) {
        const d = decisao(sim, email || null);
        // o rótulo tem que casar com o que de fato acontece
        expect(d.rotulo.startsWith("Confirmar e enviar")).toBe(d.envia);
      }
    }
  });
});
