import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Nenhum texto visível pode usar o atalho "(s)".
 *
 * "1 linha(s)" e "3 cliente(s)" fazem o sistema parecer inacabado, e o Clayton
 * já apontou isso uma vez numa tela publicada. O certo é `plural(n, ...)`.
 *
 * Este teste varre src/ e falha se o atalho voltar. Ele ignora:
 *  - comentários (que podem citar o problema para explicá-lo);
 *  - código de verdade que por acaso tem parênteses, como `setConfirm(s)`
 *    ou `new Set(s)` — para isso só olhamos strings de texto.
 */
const RAIZ = join(process.cwd(), "src");

function arquivos(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) {
      if (nome !== "test" && nome !== "node_modules") arquivos(p, acc);
    } else if (/\.(ts|tsx)$/.test(nome)) {
      acc.push(p);
    }
  }
  return acc;
}

/** Tira comentários de linha e de bloco antes de procurar. */
function semComentarios(fonte: string): string {
  return fonte
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/([^:])\/\/.*$/gm, "$1");
}

/**
 * Só o que aparece escrito na tela.
 *
 * Uma palavra com "(s)" só é problema se for TEXTO. `appendChild(s)` e
 * `edit(s)` são código e têm parênteses de chamada — por isso a palavra precisa
 * parecer uma palavra de verdade: minúscula, sem par antes, sem `(` logo depois
 * de outra letra.
 */
function textosVisiveis(fonte: string): string {
  const partes: string[] = [];
  for (const m of fonte.matchAll(/["'`]([^"'`]{2,200})["'`]/g)) partes.push(m[1] ?? "");
  for (const m of fonte.matchAll(/>([^<>{}]{2,200})</g)) partes.push(m[1] ?? "");
  return partes.join("\n");
}

/** O trecho é texto para o usuário, ou código com parênteses de chamada? */
function pareceTextoDeTela(linha: string): boolean {
  // `${...}` e chamadas de função ficam de fora
  const limpa = linha.replace(/\$\{[^}]*\}/g, " ");
  const m = /\b([a-zà-ú]{3,})\(s\)/gi.exec(limpa);
  if (!m) return false;
  const palavra = m[1] ?? "";
  // "variable(s)" e "test(s)" ficam em mensagem de erro interna: só texto em
  // português interessa. Fora isso, a palavra não pode ter vindo de código.
  const antes = limpa.slice(Math.max(0, (m.index ?? 0) - 1), m.index ?? 0);
  const depois = limpa.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 1);
  if (antes === "." || antes === ")" || depois === ";") return false; // método de objeto
  // "onClick={() => edit(s)}" e afins: a "palavra" tem maiúscula ou não é
  // texto de tela. Texto em português aqui é sempre palavra comum, minúscula.
  if (palavra !== palavra.toLowerCase()) return false;
  // chamadas de função nunca têm espaço nem ponto antes do parêntese
  if (/[A-Za-z_$]\s?\(s\)\s*[})]/.test(limpa)) return false;
  // descarta nomes técnicos em inglês, que só aparecem em log/erro interno
  const TECNICOS = /^(variable|test|record|null|undefined|item)$/i;
  return !TECNICOS.test(palavra);
}

describe("textos do sistema", () => {
  it('nenhum texto visível usa o atalho "(s)"', () => {
    const achados: string[] = [];
    for (const arq of arquivos(RAIZ)) {
      if (arq.includes("utils.ts")) continue; // o próprio plural explica o problema
      const fonte = semComentarios(readFileSync(arq, "utf8"));
      for (const linha of textosVisiveis(fonte).split("\n")) {
        if (pareceTextoDeTela(linha)) {
          achados.push(`${arq.replace(RAIZ, "src")}: ${linha.trim().slice(0, 90)}`);
        }
      }
    }
    expect(achados, `use plural() em vez de "(s)":\n${achados.join("\n")}`).toEqual([]);
  });
});
