/**
 * Dinheiro em reais ↔ centavos.
 *
 * O banco guarda centavos (inteiro), a pessoa digita "29,90". Estes três
 * helpers são o único lugar que faz essa conversão, para não ter uma versão
 * diferente em cada tela.
 */

/**
 * Lê o valor que a pessoa digitou e devolve centavos.
 *
 * Aceita "29,90", "29.90", "R$ 29,90", "1.234,56", "1234", "" e "0".
 * Devolve `null` para vazio e `"invalido"` para o que não é número.
 */
export function parseMoney(input: string | null | undefined): number | null | "invalido" {
  const bruto = (input ?? "").trim();
  if (!bruto) return null;

  // tira tudo que não é dígito, vírgula, ponto ou sinal
  const limpo = bruto.replace(/[^\d.,-]/g, "");
  if (!limpo || !/\d/.test(limpo)) return "invalido";

  const temVirgula = limpo.includes(",");
  const temPonto = limpo.includes(".");

  let normalizado: string;
  if (temVirgula && temPonto) {
    // "1.234,56" — o ponto é milhar, a vírgula é decimal
    normalizado = limpo.replace(/\./g, "").replace(",", ".");
  } else if (temVirgula) {
    normalizado = limpo.replace(",", ".");
  } else if (temPonto) {
    // "1.234" com 3 dígitos depois do ponto é milhar; "29.90" é decimal
    const partes = limpo.split(".");
    const [inteiro = "", decimal = ""] = partes;
    normalizado =
      partes.length === 2 && decimal.length === 3 && inteiro.length <= 3 && !decimal.startsWith("0")
        ? limpo.replace(".", "")
        : limpo;
  } else {
    normalizado = limpo;
  }

  const numero = Number(normalizado);
  if (!Number.isFinite(numero) || numero < 0) return "invalido";

  return Math.round(numero * 100);
}

/** Centavos → "29,90", para preencher o campo. */
export function moneyToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "";
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** Centavos → texto para mostrar na tela. */
export function formatMoney(cents: number | null | undefined): string {
  const v = (cents ?? 0) / 100;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
