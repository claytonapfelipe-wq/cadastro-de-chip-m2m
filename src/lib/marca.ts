/**
 * Marca aplicada na tela.
 *
 * A cor do sistema sai de variáveis CSS (`--primary`, `--sidebar`, …), então
 * trocar a marca é só reescrever essas variáveis. Nada de recompilar: a mesma
 * tela muda de cor na hora.
 *
 * Duas decisões que evitam o problema clássico desse tipo de tela:
 *
 * 1. O texto em cima de cada cor é calculado por contraste, não escolhido a
 *    dedo. Se o Clayton escolher amarelo, o texto do botão fica escuro; se
 *    escolher azul-marinho, fica branco. Sem isso, um botão amarelo com texto
 *    branco fica ilegível.
 *
 * 2. Cor escura e cor clara têm destinos diferentes. No tema claro, a cor da
 *    marca vai para os botões (`--primary`); no tema escuro, a cor crua quase
 *    sempre fica pesada sobre fundo escuro e o texto do botão se perde, então
 *    ela é clareada até ter contraste suficiente. O resultado é a marca
 *    aparecendo nos dois temas sem sumir.
 */

import type { Marca } from "@/lib/api/settings.server";

// O tipo mora junto do servidor (é ele que lê o banco); aqui é reexportado
// para quem só cuida da tela não precisar importar do servidor.
export type { Marca };

/** Marca usada quando o banco não responde: a CarBlock como está hoje. */
export const MARCA_PADRAO: Marca = {
  nome_fantasia: "Carblock Rastreadores",
  subtitulo: "Cadastro de Chips M2M",
  cor_primaria: "#161622",
  cor_menu: "#101A38",
  logo_interno: null,
  logo_login: null,
  fundo_login: null,
  favicon: null,
};

type RGB = { r: number; g: number; b: number };

/** Aceita #RGB ou #RRGGBB e devolve null quando não é cor. */
export function lerCor(hex: string | null | undefined): RGB | null {
  if (typeof hex !== "string") return null;
  const limpo = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(limpo)) {
    const [r, g, b] = limpo.split("").map((c) => parseInt(c + c, 16)) as [number, number, number];
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(limpo)) {
    return {
      r: parseInt(limpo.slice(0, 2), 16),
      g: parseInt(limpo.slice(2, 4), 16),
      b: parseInt(limpo.slice(4, 6), 16),
    };
  }
  return null;
}

export function paraHex({ r, g, b }: RGB): string {
  const c = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Luminância relativa (WCAG). Serve para saber se a cor é clara ou escura. */
export function luminancia(c: RGB): number {
  const canal = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(c.r) + 0.7152 * canal(c.g) + 0.0722 * canal(c.b);
}

/** Razão de contraste entre duas cores (1 = igual, 21 = preto no branco). */
export function contraste(a: RGB, b: RGB): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  const maior = Math.max(la, lb);
  const menor = Math.min(la, lb);
  return (maior + 0.05) / (menor + 0.05);
}

/** Texto que fica legível em cima da cor dada: branco ou quase preto. */
export function textoEmCima(c: RGB): string {
  const branco: RGB = { r: 255, g: 255, b: 255 };
  const escuro: RGB = { r: 22, g: 22, b: 34 };
  return contraste(c, branco) >= contraste(c, escuro) ? "#FFFFFF" : "#161622";
}

/** Clareia (ou escurece) uma cor até ela contrastar com o fundo. */
export function ajustarAteContrastar(c: RGB, fundo: RGB, minimo = 3, maxPassos = 40): RGB {
  if (contraste(c, fundo) >= minimo) return c;
  const alvo: RGB = luminancia(fundo) > 0.5 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  let melhor = c;
  for (let i = 1; i <= maxPassos; i++) {
    const t = i / maxPassos;
    melhor = {
      r: c.r + (alvo.r - c.r) * t,
      g: c.g + (alvo.g - c.g) * t,
      b: c.b + (alvo.b - c.b) * t,
    };
    if (contraste(melhor, fundo) >= minimo) return melhor;
  }
  return melhor;
}

/** Mistura duas cores (0 = a primeira, 1 = a segunda). */
export function misturar(a: RGB, b: RGB, t: number): RGB {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

/** Cor de destaque suave para cartões e realces, tirada da cor da marca. */
function tomSuave(base: RGB, fundo: RGB): string {
  return paraHex(misturar(fundo, base, 0.12));
}

/**
 * Devolve as variáveis CSS da marca, por tema.
 *
 * No tema claro a cor da marca vai direto para `--primary` (o botão precisa
 * parecer a marca). No tema escuro ela é clareada até aparecer sobre o fundo
 * escuro, senão o botão vira um retângulo invisível.
 */
export function variaveisDaMarca(marca: Marca): {
  claro: Record<string, string>;
  escuro: Record<string, string>;
} {
  const primaria = lerCor(marca.cor_primaria) ?? lerCor(MARCA_PADRAO.cor_primaria)!;
  const menu = lerCor(marca.cor_menu) ?? lerCor(MARCA_PADRAO.cor_menu)!;

  // tema claro: fundo do app é #F4F6FB
  const fundoClaro: RGB = { r: 0xf4, g: 0xf6, b: 0xfb };
  const textoPrimariaClaro = textoEmCima(primaria);

  // tema escuro: fundo é #11121A
  const fundoEscuro: RGB = { r: 0x11, g: 0x12, b: 0x1a };
  const primariaEscura = ajustarAteContrastar(primaria, fundoEscuro, 3.2);
  const textoPrimariaEscura = textoEmCima(primariaEscura);

  const menuEscuro = luminancia(menu) > 0.35 ? misturar(menu, fundoEscuro, 0.62) : menu;

  return {
    claro: {
      "--primary": paraHex(primaria),
      "--primary-foreground": textoPrimariaClaro,
      "--ring": paraHex(primaria),
      "--secondary": tomSuave(primaria, fundoClaro),
      "--secondary-foreground": paraHex(ajustarAteContrastar(primaria, fundoClaro, 4.5)),
      "--accent": tomSuave(primaria, fundoClaro),
      "--accent-foreground": paraHex(ajustarAteContrastar(primaria, fundoClaro, 4.5)),
      "--sidebar": paraHex(menu),
      "--sidebar-foreground": textoEmCima(menu),
      "--sidebar-accent": paraHex(misturar(menu, { r: 255, g: 255, b: 255 }, 0.1)),
      "--sidebar-border": paraHex(misturar(menu, { r: 255, g: 255, b: 255 }, 0.16)),
    },
    escuro: {
      "--primary": paraHex(primariaEscura),
      "--primary-foreground": textoPrimariaEscura,
      "--ring": paraHex(primariaEscura),
      "--secondary": paraHex(misturar(fundoEscuro, primariaEscura, 0.22)),
      "--secondary-foreground": "#EEEEFF",
      "--accent": paraHex(misturar(fundoEscuro, primariaEscura, 0.26)),
      "--accent-foreground": "#EEEEFF",
      "--sidebar": paraHex(menuEscuro),
      "--sidebar-foreground": "#FFFFFF",
      "--sidebar-accent": paraHex(misturar(menuEscuro, { r: 255, g: 255, b: 255 }, 0.1)),
      "--sidebar-border": paraHex(misturar(menuEscuro, { r: 255, g: 255, b: 255 }, 0.14)),
    },
  };
}

/** Nome do bloco de estilo que guarda as cores da marca. */
const ID_ESTILO = "carblock-marca";

/** Chave onde o navegador guarda a última marca aplicada. */
export const CHAVE_CACHE = "carblock-marca-css";

/**
 * CSS da marca, pronto para virar texto.
 *
 * Sai daqui tanto para o `<style>` da tela quanto para o cache do navegador,
 * então a conta do contraste mora num lugar só.
 */
export function cssDaMarca(marca: Marca): string {
  const { claro, escuro } = variaveisDaMarca(marca);
  const paraCss = (v: Record<string, string>) =>
    Object.entries(v)
      .map(([k, val]) => `${k}:${val};`)
      .join("");
  return `:root{${paraCss(claro)}}.dark{${paraCss(escuro)}}`;
}

/**
 * Guarda a marca no navegador para a próxima visita.
 *
 * O `loader` do servidor não chega ao HTML deste projeto (é o mesmo motivo
 * que já deixava as chaves do push vazias), então a cor só pode ser aplicada
 * depois que a página carrega. Sem este cache, quem escolheu outra cor veria
 * um piscar da cor padrão a cada visita. Com ele, o `<head>` acerta de
 * primeira.
 */
export function guardarCache(marca: Marca) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      CHAVE_CACHE,
      JSON.stringify({ css: cssDaMarca(marca), favicon: marca.favicon }),
    );
  } catch {
    // Modo privativo ou cota cheia: sem cache, só perde a primeira pintura.
  }
}

/**
 * Escreve as cores na página.
 *
 * Usa um `<style>` com a mesma especificidade do `:root` e do `.dark`, e como
 * ele entra depois da folha do app, ganha. `style.setProperty` no `<html>`
 * não servia: `:root` da folha venceria as propriedades soltas.
 */
export function aplicarCores(marca: Marca) {
  if (typeof document === "undefined") return;
  const css = cssDaMarca(marca);
  let el = document.getElementById(ID_ESTILO) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = ID_ESTILO;
    document.head.appendChild(el);
  }
  if (el.textContent !== css) el.textContent = css;
}

/** Troca o ícone da aba (e do app instalado) pela imagem da marca. */
export function aplicarFavicon(marca: Marca) {
  if (typeof document === "undefined") return;
  if (!marca.favicon) return;
  const trocar = (rel: string) => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`));
    const alvo = links[0];
    if (alvo) {
      alvo.href = marca.favicon!;
      return;
    }
    const l = document.createElement("link");
    l.rel = rel;
    l.href = marca.favicon!;
    document.head.appendChild(l);
  };
  trocar("icon");
  trocar("apple-touch-icon");
}

/**
 * Lê a marca no navegador, para quem não pode chamar a RPC de administrador
 * (colaborador) mas precisa ver a cor certa.
 */
export async function buscarMarca(): Promise<Marca> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.rpc("marca_publica" as never);
  if (error || !data) return MARCA_PADRAO;
  return normMarca(data as Partial<Marca>);
}

/** Junta o que veio do banco com o padrão, campo por campo. */
export function normMarca(v: Partial<Marca> | null | undefined): Marca {
  const cor = (c: unknown, def: string) =>
    typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : def;
  const arte = (u: unknown) => (typeof u === "string" && u.trim() ? u.trim() : null);
  const texto = (t: unknown, def: string) =>
    typeof t === "string" && t.trim() ? t.trim().slice(0, 60) : def;

  return {
    nome_fantasia: texto(v?.nome_fantasia, MARCA_PADRAO.nome_fantasia),
    subtitulo: texto(v?.subtitulo, MARCA_PADRAO.subtitulo),
    cor_primaria: cor(v?.cor_primaria, MARCA_PADRAO.cor_primaria),
    cor_menu: cor(v?.cor_menu, MARCA_PADRAO.cor_menu),
    logo_interno: arte(v?.logo_interno),
    logo_login: arte(v?.logo_login),
    fundo_login: arte(v?.fundo_login),
    favicon: arte(v?.favicon),
  };
}

/** Cores prontas para escolher com um clique. */
export const CORES_SUGERIDAS = [
  { nome: "Grafite", valor: "#161622" },
  { nome: "Azul CarBlock", valor: "#2F49E0" },
  { nome: "Marinho", valor: "#101A38" },
  { nome: "Roxo", valor: "#7070FF" },
  { nome: "Vermelho", valor: "#E6004C" },
  { nome: "Verde", valor: "#00875A" },
  { nome: "Laranja", valor: "#F5A524" },
  { nome: "Turquesa", valor: "#0E7C86" },
] as const;
