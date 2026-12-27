import { MOTIVOS_CANCELAMENTO, formatarJustificativaCancelamento } from "@/lib/cancellation-reasons";
// Fornecedores/operadoras (somente servidor). Toda escrita passa por RPC no banco com o
// cliente do próprio usuário: o ator é auth.uid() e a auditoria é gravada na mesma transação.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { AppError } from "./core.server";
import { fail } from "./chips.server";
import {
  alertKeySchema,
  alertsFeedSchema,
  carrierActiveSchema,
  carrierNameSchema,
  carrierSaveSchema,
  stockAckSchema,
  stockSummarySchema,
  supplierActiveSchema,
  supplierSchema,
  supplierStockAlertSchema,
} from "@/lib/supplier-rules";
import { dashboardSchema } from "@/lib/dashboard-rules";
import {
  stockBoardSchema,
  stockMinSchema,
  stockRequestRowSchema,
  stockRequestSchema,
  stockRequestUndoSchema,
} from "@/lib/stock-rules";

type DB = SupabaseClient<Database>;

/**
 * Traduz o erro do banco em portugues, dizendo o que aconteceu. Antes o
 * motivo real se perdia atras de "Nao foi possivel concluir a operacao".
 * O tradutor de chips e a fonte unica: aqui so se preserva a assinatura.
 */
function dbError(e: { code?: string; message: string }): AppError {
  try {
    fail({ code: e.code ?? "XXXXX", message: e.message });
  } catch (traduzido) {
    if (traduzido instanceof AppError) return traduzido;
    throw traduzido;
  }
  return new AppError("Não foi possível concluir a operação.");
}

export async function requireActiveUser(caller: DB, userId: string) {
  const { data, error } = await caller.rpc("is_active_user", { _user_id: userId });
  if (error || data !== true) throw new AppError("Acesso restrito a usuários ativos.");
}

export async function listSuppliers(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const [s, c] = await Promise.all([
    caller
      .from("suppliers")
      .select(
        "id, company_name, contact_name, phone, email, cancellation_email, notes, active, created_at, updated_at, stock_alert_enabled, min_stock, supplier_carriers(carrier_id)",
      )
      .order("company_name")
      .limit(1000),
    caller.from("carriers").select("id, name, active").order("name").limit(1000),
  ]);
  if (s.error || c.error) throw new AppError("Falha ao carregar fornecedores.");
  return {
    suppliers: (s.data ?? []).map(({ supplier_carriers, ...r }) => ({
      ...r,
      carrier_ids: (supplier_carriers ?? []).map((x) => x.carrier_id),
    })),
    carriers: c.data ?? [],
  };
}

export async function saveSupplier(
  caller: DB,
  userId: string,
  raw: z.input<typeof supplierSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = supplierSchema.parse(raw);
  const { data, error } = await caller.rpc("save_supplier", {
    p_id: (i.id ?? null) as string,
    p_company_name: i.company_name,
    p_contact_name: i.contact_name as string,
    p_phone: i.phone as string,
    p_email: i.email as string,
    p_notes: i.notes as string,
    p_carrier_ids: i.carrier_ids,
  });
  if (error) throw dbError(error);
  return { id: data as string };
}

export async function setSupplierActive(
  caller: DB,
  userId: string,
  raw: z.input<typeof supplierActiveSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = supplierActiveSchema.parse(raw);
  const { error } = await caller.rpc("set_supplier_active", { p_id: i.id, p_active: i.active });
  if (error) throw dbError(error);
  return { id: i.id, active: i.active };
}

export async function createCarrier(
  caller: DB,
  userId: string,
  raw: z.input<typeof carrierNameSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = carrierNameSchema.parse(raw);
  const { data, error } = await caller.rpc("create_carrier", { p_name: i.name });
  if (error) throw dbError(error);
  const r = data as unknown as { id: string; name: string; active: boolean };
  return { id: r.id, name: r.name, active: r.active };
}

/** Renomeia uma operadora existente. */
export async function saveCarrier(
  caller: DB,
  userId: string,
  raw: z.input<typeof carrierSaveSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = carrierSaveSchema.parse(raw);
  const { data, error } = await caller.rpc("save_carrier", {
    p_id: (i.id ?? null) as never,
    p_name: i.name,
  });
  if (error) throw dbError(error);
  const r = data as unknown as { id: string; name: string; active: boolean };
  return { id: r.id, name: r.name, active: r.active };
}

/** Inativa ou reativa uma operadora. O banco recusa se houver chip usando. */
export async function setCarrierActive(
  caller: DB,
  userId: string,
  raw: z.input<typeof carrierActiveSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = carrierActiveSchema.parse(raw);
  const { data, error } = await caller.rpc("set_carrier_active", {
    p_id: i.id,
    p_active: i.active,
  });
  if (error) throw dbError(error);
  const r = data as unknown as { id: string; name: string; active: boolean };
  return { id: r.id, name: r.name, active: r.active };
}

/** Liga/desliga o aviso de estoque baixo e define o mínimo deste fornecedor. */
export async function saveSupplierStockAlert(
  caller: DB,
  userId: string,
  raw: z.input<typeof supplierStockAlertSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = supplierStockAlertSchema.parse(raw);
  // O servidor chama esta RPC sem JWT do usuário, então auth.uid() chega nulo.
  // Mandar o ator explicitamente é o que faz a função reconhecer quem salvou.
  const { error } = await caller.rpc("save_supplier_stock_alert", {
    p_id: i.id,
    p_enabled: i.enabled,
    p_min_stock: i.min_stock,
    p_actor: userId,
  });
  if (error) throw dbError(error);
  return { id: i.id, enabled: i.enabled, min_stock: i.min_stock };
}

/** Estoque livre por fornecedor, os alertas ativos e os já confirmados. */
export async function supplierStockSummary(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("supplier_stock_summary" as never, {} as never);
  if (error) throw dbError(error);
  return stockSummarySchema.parse(data);
}

/**
 * Confirma que o alerta de estoque daquele fornecedor foi resolvido: o aviso
 * some até a situação piorar. Versão antiga, da tela do fornecedor — o sino
 * usa ackAlert (chave do feed).
 */
export async function ackStockAlert(
  caller: DB,
  userId: string,
  raw: z.input<typeof stockAckSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = stockAckSchema.parse(raw);
  const { error } = await caller.rpc("ack_supplier_stock_alert" as never, { p_id: i.id } as never);
  if (error) throw dbError(error);
  return { id: i.id, acknowledged: true };
}

/** Desfaz a confirmação do alerta de estoque. */
export async function unackStockAlert(
  caller: DB,
  userId: string,
  raw: z.input<typeof stockAckSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = stockAckSchema.parse(raw);
  const { error } = await caller.rpc(
    "unack_supplier_stock_alert" as never,
    { p_id: i.id } as never,
  );
  if (error) throw dbError(error);
  return { id: i.id, acknowledged: false };
}

/* ---------------------------------------------------------------------- */
/* Central de alertas — o sino do topo                                    */
/* ---------------------------------------------------------------------- */

/** Todo alerta do sistema num lugar só: estoque, conferência, ativação, reativação. */
export async function alertsFeed(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("alerts_feed" as never, {} as never);
  if (error) throw dbError(error);
  return alertsFeedSchema.parse(data);
}

/** Confirma que o alerta foi resolvido: ele some do sino até a situação piorar. */
export async function ackAlert(caller: DB, userId: string, raw: z.input<typeof alertKeySchema>) {
  await requireActiveUser(caller, userId);
  const i = alertKeySchema.parse(raw);
  const { error } = await caller.rpc("ack_alert" as never, { p_key: i.key } as never);
  if (error) throw dbError(error);
  return { key: i.key, acknowledged: true };
}

/** Desfaz a confirmação: o alerta volta ao sino na hora. */
export async function unackAlert(caller: DB, userId: string, raw: z.input<typeof alertKeySchema>) {
  await requireActiveUser(caller, userId);
  const i = alertKeySchema.parse(raw);
  const { error } = await caller.rpc("unack_alert" as never, { p_key: i.key } as never);
  if (error) throw dbError(error);
  return { key: i.key, acknowledged: false };
}

/* ---------------------------------------------------------------------- */
/* Estoque por fornecedor x operadora                                     */
/* ---------------------------------------------------------------------- */

/** Painel de estoque: uma linha por fornecedor x operadora. */
export async function stockBoard(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("stock_board" as never, {} as never);
  if (error) throw dbError(error);
  return stockBoardSchema.parse(data);
}

/** Define o mínimo no fornecedor (carrier_id null) ou só no par. */
export async function saveStockMin(
  caller: DB,
  userId: string,
  raw: z.input<typeof stockMinSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = stockMinSchema.parse(raw);
  const { data, error } = await caller.rpc("save_stock_min" as never, {
    p_supplier_id: i.supplier_id,
    p_carrier_id: i.carrier_id,
    p_min_stock: i.min_stock,
    p_enabled: i.enabled,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return stockBoardSchema.parse(data);
}

/**
 * "Não fazemos novos pedidos desta linha": tira o aviso de estoque mínimo
 * do par (ou do fornecedor inteiro, quando carrier_id é nulo).
 */
export async function saveNoNewOrders(
  caller: DB,
  userId: string,
  raw: { supplier_id: string; carrier_id: string | null; no_new_orders: boolean },
) {
  await requireActiveUser(caller, userId);
  const i = z
    .object({
      supplier_id: z.string().uuid(),
      carrier_id: z.string().uuid().nullable(),
      no_new_orders: z.boolean(),
    })
    .parse(raw);
  const { data, error } = await caller.rpc("save_no_new_orders" as never, {
    p_supplier_id: i.supplier_id,
    p_carrier_id: i.carrier_id,
    p_no_new_orders: i.no_new_orders,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return data as { ok: boolean; no_new_orders: boolean };
}

/** "Pedido feito": tira o aviso do sino e segura novo aviso por 2 horas. */
export async function ackStockRequest(
  caller: DB,
  userId: string,
  raw: z.input<typeof stockRequestSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = stockRequestSchema.parse(raw);
  const { data, error } = await caller.rpc("ack_stock_request" as never, {
    p_alert_key: i.alert_key,
    p_quantity: i.quantity,
    p_note: i.note,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return z
    .object({
      ok: z.boolean(),
      request_id: z.string().uuid(),
      supplier_name: z.string(),
      carrier_name: z.string().nullable(),
      quantity: z.number().int(),
      stock: z.number().int(),
      min: z.number().int(),
    })
    .parse(data);
}

/** Desfaz o pedido (pediu errado, cancelou a compra): o alerta volta. */
export async function undoStockRequest(
  caller: DB,
  userId: string,
  raw: z.input<typeof stockRequestUndoSchema>,
) {
  await requireActiveUser(caller, userId);
  const i = stockRequestUndoSchema.parse(raw);
  const { error } = await caller.rpc("undo_stock_request" as never, {
    p_request_id: i.request_id,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return { ok: true };
}

/** Histórico de pedidos (da ficha do fornecedor e da tela de estoque). */
export async function stockRequestsList(caller: DB, userId: string, supplier?: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("stock_requests_list" as never, {
    p_supplier: supplier ?? null,
  } as never);
  if (error) throw dbError(error);
  return z.array(stockRequestRowSchema).parse(data);
}
/** Painel único: o nível de detalhe vem do banco conforme o papel. */
export async function dashboardGeral(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("dashboard_geral" as never, {} as never);
  if (error) throw dbError(error);
  return dashboardSchema.parse(data);
}

/**
 * Linhas que podem ir para cancelamento.
 *
 * Regra do dono (19/12/2026): a busca precisa achar TODA linha de qualquer
 * fornecedor — ativa, aguardando ativação ou inativa. A lista traz também o
 * nome de quem está com a linha (cliente ou revendedor), porque linha em uso
 * aparece mas não pode ser selecionada: precisa desvincular antes.
 */
export async function cancellationCandidates(
  caller: DB,
  userId: string,
  raw: { supplier?: string; carrier?: string; q?: string } | undefined,
) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("cancellation_candidates" as never, {
    p_data: raw ?? {},
  } as never);
  if (error) throw dbError(error);
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        iccid: z.string(),
        msisdn: z.string().nullable().default(null),
        carrier_id: z.string().uuid(),
        carrier_name: z.string(),
        supplier_id: z.string().uuid(),
        supplier_name: z.string(),
        status: z.string(),
        activation_date: z.string().nullable().default(null),
        /** Nome do cliente ou revendedor que está com a linha. */
        holder_name: z.string().nullable().default(null),
        /** Sem dono: pode ser selecionada para cancelamento. */
        available: z.boolean().default(true),
      }),
    )
    .parse(data);
}

/** Envia linhas para cancelamento de uma vez, com e-mail opcional ao fornecedor. */
export async function cancelChipsBulk(
  caller: DB,
  userId: string,
  raw: { chip_ids: string[]; reason: string; custom_reason?: string | null; note?: string | null; send_email?: boolean },
) {
  await requireActiveUser(caller, userId);
  const input = z
    .object({
      chip_ids: z.array(z.string().uuid()).min(1, "Selecione pelo menos uma linha.").max(500)
        .refine(ids => new Set(ids).size === ids.length, "Há linhas repetidas no pedido."),
      reason: z.enum(MOTIVOS_CANCELAMENTO),
      custom_reason: z.string().trim().max(200).nullable().optional(),
      note: z.string().trim().max(1000).nullable().optional(),
      send_email: z.boolean().default(false),
    })
    .parse(raw);

  const justificativa = formatarJustificativaCancelamento(input);

  const { data, error } = await caller.rpc("cancel_chips_bulk" as never, {
    p_chip_ids: input.chip_ids,
    p_note: justificativa,
    p_send_email: input.send_email,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return z
    .object({
      ok: z.boolean(),
      batch_id: z.string().uuid(),
      linhas: z.number().int(),
      supplier_name: z.string(),
      email: z.string().nullable(),
      email_status: z.string(),
    })
    .parse(data);
}

/** Lotes de cancelamento pedidos, com quantas já foram confirmadas. */
export async function cancellationBatches(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("cancellation_batches_list" as never, {} as never);
  if (error) throw dbError(error);
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        supplier_id: z.string().uuid(),
        supplier_name: z.string(),
        asked_at: z.string(),
        total_lines: z.number().int(),
        asked_by_name: z.string().nullable().default(null),
        email_to: z.string().nullable().default(null),
        email_status: z.string(),
        note: z.string().nullable().default(null),
        confirmadas: z.number().int(),
        aguardando: z.number().int(),
      }),
    )
    .parse(data);
}

/** E-mail do setor de cancelamento do fornecedor. */
export async function setSupplierCancellationEmail(
  caller: DB,
  userId: string,
  raw: { id: string; email: string | null },
) {
  await requireActiveUser(caller, userId);
  const i = z
    .object({
      id: z.string().uuid(),
      email: z
        .string()
        .trim()
        .toLowerCase()
        .max(254)
        .refine((v) => !v || z.string().email().safeParse(v).success, "E-mail inválido.")
        .nullable(),
    })
    .parse(raw);

  // Grava por RPC: a tabela suppliers não tem política de UPDATE, então o
  // update direto barrava o salvamento do fornecedor inteiro com 42501.
  const { error } = await caller.rpc("save_supplier_cancellation_email" as never, {
    p_id: i.id,
    p_email: i.email,
    p_actor: userId,
  } as never);
  if (error) throw dbError(error);
  return { id: i.id, email: i.email || null };
}
/* ============================================================================
 * Contadores de chips por fornecedor
 *
 * Lidos ao vivo de `chips` (RPC `chips_por_fornecedor`), não de tabela de
 * totais: chip que entra por importação, cadastro manual ou SQL aparece na
 * contagem na hora.
 * ========================================================================== */

/** Resumo de um fornecedor, como sai da RPC de lista. */
export type ContagemFornecedor = {
  supplier_id: string;
  company_name: string;
  total: number;
  ativo: number;
  disponivel: number;
  aguardando: number;
  em_cancelamento: number;
  cancelado: number;
  inativo: number;
  descartado: number;
  operadoras: {
    carrier_id: string;
    carrier_name: string;
    total: number;
    ativo: number;
    disponivel: number;
    aguardando: number;
    cancelado: number;
  }[];
};

/** Detalhe de um fornecedor: o mesmo resumo, aberto por operadora. */
export type DetalheFornecedor = Omit<ContagemFornecedor, "operadoras"> & {
  com_cliente: number;
  com_revendedor: number;
  sem_imei: number;
  sem_custo: number;
  custo_mes_cents: number;
  operadoras: {
    carrier_id: string;
    carrier_name: string;
    total: number;
    ativo: number;
    disponivel: number;
    aguardando: number;
    em_cancelamento: number;
    cancelado: number;
    inativo: number;
    descartado: number;
  }[];
};

export async function chipsPorFornecedor(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("chips_por_fornecedor" as never);
  if (error) throw dbError(error);
  return (data ?? []) as unknown as ContagemFornecedor[];
}

export async function detalheFornecedor(caller: DB, userId: string, id: string) {
  await requireActiveUser(caller, userId);
  const { data, error } = await caller.rpc("chips_por_fornecedor" as never, {
    p_supplier_id: id,
  } as never);
  if (error) throw dbError(error);
  return data as unknown as DetalheFornecedor;
}
