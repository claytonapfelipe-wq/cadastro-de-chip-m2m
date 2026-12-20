import { z } from "zod";

/* ---------------------------------------------------------------------- */
/* Estoque por fornecedor x operadora (painel /estoque)                   */
/* ---------------------------------------------------------------------- */

export const stockPairSchema = z.object({
  alert_key: z.string(),
  supplier_id: z.string().uuid(),
  supplier_name: z.string(),
  contact_name: z.string().nullable().default(null),
  phone: z.string().nullable().default(null),
  email: z.string().nullable().default(null),
  carrier_id: z.string().uuid().nullable().default(null),
  carrier_name: z.string(),
  disponiveis: z.number().int(),
  aguardando: z.number().int(),
  estoque: z.number().int(),
  inativas: z.number().int(),
  minimo: z.number().int(),
  minimo_proprio: z.number().int().nullable().default(null),
  minimo_herdado: z.boolean().default(true),
  alerta_ligado: z.boolean().default(true),
  nao_pedir: z.boolean().default(false),
  supplier_nao_pedir: z.boolean().default(false),
  situacao: z.enum(["ok", "atencao", "abaixo", "zerado", "sem_pedido"]),
  falta: z.number().int(),
  sugestao_pedido: z.number().int(),
  pedido_pendente: z.boolean().default(false),
  ultimo_pedido: z.string().nullable().default(null),
});
export type StockPair = z.infer<typeof stockPairSchema>;

export const stockResumoSchema = z.object({
  disponiveis: z.number().int(),
  aguardando: z.number().int(),
  estoque: z.number().int(),
  inativas: z.number().int(),
  abaixo: z.number().int(),
  zerados: z.number().int(),
  pares: z.number().int(),
});
export type StockResumo = z.infer<typeof stockResumoSchema>;

export const stockBoardSchema = z.object({
  rows: z.array(stockPairSchema),
  resumo: stockResumoSchema,
});
export type StockBoard = z.infer<typeof stockBoardSchema>;

/** Salvar o mínimo: operadora nula = nível fornecedor (vale para todas). */
export const stockMinSchema = z.object({
  supplier_id: z.string().uuid(),
  carrier_id: z.string().uuid().nullable().default(null),
  min_stock: z
    .number()
    .int("Use um número inteiro.")
    .min(0, "O mínimo não pode ser negativo.")
    .max(100000, "Mínimo muito alto."),
  enabled: z.boolean().default(true),
});

/** Confirmar que o pedido foi feito. */
export const stockRequestSchema = z.object({
  alert_key: z.string().min(6).max(200),
  quantity: z.number().int().min(1).max(100000).nullable().default(null),
  note: z.string().trim().max(500).nullable().default(null),
});

export const stockRequestUndoSchema = z.object({
  request_id: z.string().uuid(),
});

export const stockRequestRowSchema = z.object({
  id: z.string().uuid(),
  supplier_id: z.string().uuid(),
  supplier_name: z.string(),
  carrier_id: z.string().uuid().nullable().default(null),
  carrier_name: z.string().nullable().default(null),
  requested_at: z.string(),
  quantity: z.number().int(),
  stock_at_request: z.number().int(),
  min_at_request: z.number().int(),
  requested_by_name: z.string().nullable().default(null),
  note: z.string().nullable().default(null),
  cancelled_at: z.string().nullable().default(null),
});
export type StockRequestRow = z.infer<typeof stockRequestRowSchema>;

/** Rótulo e cor por situação: uma fonte só para lista, painel e sino. */
export const STOCK_SITUACAO_LABEL: Record<StockPair["situacao"], string> = {
  ok: "Em dia",
  atencao: "Atenção",
  abaixo: "Abaixo do mínimo",
  zerado: "Zerado",
  sem_pedido: "Sem novos pedidos",
};

/** Verde ok, âmbar atenção, vermelho abaixo, vermelho escuro zerado. */
export const STOCK_SITUACAO_CLASSE: Record<StockPair["situacao"], string> = {
  ok: "border-l-4 border-l-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20",
  atencao: "border-l-4 border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/20",
  abaixo: "border-l-4 border-l-red-500 bg-red-50/60 dark:bg-red-950/20",
  zerado: "border-l-4 border-l-red-800 bg-red-100/70 dark:bg-red-950/40",
  sem_pedido: "border-l-4 border-l-slate-400 bg-slate-50/60 dark:bg-slate-900/30",
};

/**
 * Texto do pedido, pronto para colar no WhatsApp do fornecedor.
 * É o mesmo que o botão "copiar pedido" põe na área de transferência.
 */
export function textoPedido(p: StockPair): string {
  const qtd = Math.max(p.sugestao_pedido, 1);
  const quem = p.contact_name ? ` ${p.contact_name.split(" ")[0]}` : "";
  return (
    `Olá${quem}! Preciso de ${qtd} ${qtd === 1 ? "linha" : "linhas"} ${p.carrier_name} ` +
    `da ${p.supplier_name}. Hoje temos ${p.estoque} em estoque. ` +
    `Pode confirmar disponibilidade e prazo?`
  );
}

/** Agrupa por fornecedor mantendo a ordem, para a tela em seções. */
export function agruparPorFornecedor(rows: StockPair[]) {
  const mapa = new Map<
    string,
    { id: string; nome: string; contato: string | null; pares: StockPair[] }
  >();
  for (const r of rows) {
    const atual = mapa.get(r.supplier_id);
    if (atual) atual.pares.push(r);
    else
      mapa.set(r.supplier_id, {
        id: r.supplier_id,
        nome: r.supplier_name,
        contato: r.contact_name,
        pares: [r],
      });
  }
  return [...mapa.values()];
}
