import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * O painel do sino precisa ser `fixed` e ter posição declarada por conta
 * própria.
 *
 * Já aconteceu duas vezes: o painel existia, abria, e ficava fora da tela.
 *
 * 1) preso ao cabeçalho por causa do `backdrop-blur` (resolvido com portal);
 * 2) `sm:absolute sm:right-0 sm:top-full` — fora do fluxo, `top-100%` mediu
 *    contra um pai de altura zero e o painel caiu 633px abaixo do topo,
 *    exatamente a altura da janela. Abria invisível.
 *
 * Este teste lê o arquivo e falha se a classe voltar. É mais honesto que um
 * teste de componente: mede a intenção do CSS, que é o que se perde.
 */
const ARQUIVO = join(process.cwd(), "src/components/app/StockAlerts.tsx");

function painelDoSino(): string {
  const fonte = readFileSync(ARQUIVO, "utf8");
  const marca = 'aria-label="Central de alertas"';
  const pos = fonte.indexOf(marca);
  expect(pos, "o painel do sino não foi encontrado no arquivo").toBeGreaterThan(-1);
  // a className está logo antes do role/aria
  const inicio = fonte.lastIndexOf("className=", pos);
  return fonte.slice(inicio, pos);
}

describe("painel do sino", () => {
  it("não usa `sm:absolute` (foi o que o jogou fora da tela)", () => {
    expect(painelDoSino()).not.toContain("sm:absolute");
  });

  it("não usa `sm:top-full` (media contra um pai de altura zero)", () => {
    expect(painelDoSino()).not.toContain("sm:top-full");
  });

  it("é fixed no computador, com top próprio", () => {
    const classe = painelDoSino();
    expect(classe).toContain("fixed");
    expect(classe).toMatch(/sm:top-\[4\.25rem\]/);
  });

  it("no celular continua colado no pé da tela", () => {
    const classe = painelDoSino();
    expect(classe).toContain("inset-x-0");
    expect(classe).toContain("bottom-0");
  });

  it("o painel vai por portal no body", () => {
    const fonte = readFileSync(ARQUIVO, "utf8");
    expect(fonte).toContain("createPortal(");
    expect(fonte).toContain("document.body");
  });
});
