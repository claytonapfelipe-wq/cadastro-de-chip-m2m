import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { operationPin, requireSupabaseAuth } from "./pin-middleware";
import {
  customerSchema,
  customerFilter,
  assignmentSchema,
  holderChangeSchema,
} from "@/lib/customer-rules";
export async function safeOperation<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[clientes]", e instanceof Error ? e.message : "erro");
    throw new Error(
      e instanceof Error && e.message
        ? `Não foi possível concluir: ${e.message}`
        : "Não foi possível concluir a operação.",
    );
  }
}
export const customersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof customerFilter>) => customerFilter.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).customers(context.supabase, context.userId, data),
    ),
  );
export const saveCustomerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof customerSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).saveCustomer(context.supabase, context.userId, data),
    ),
  );
export const customerActiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (i: {
      id: string;
      revision: number;
      active: boolean;
      reason?: string | undefined;
      balance?: string | undefined;
      reviewed?: Record<string, number>;
    }) =>
      z
        .object({
          id: z.string().uuid(),
          revision: z.number().int().positive(),
          active: z.boolean(),
          reason: z.string().max(250).optional(),
          balance: z.string().optional(),
          reviewed: z.record(z.string().uuid(), z.number().int()).optional(),
        })
        .parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).customerActive(context.supabase, context.userId, data),
    ),
  );
export const assignChipFn = createServerFn({ method: "POST" })
  .middleware([operationPin("assignment")])
  .inputValidator((i: z.input<typeof assignmentSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).assignChip(context.supabase, context.userId, data),
    ),
  );
export const customerDetailsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; page: number }) =>
    z.object({ id: z.string().uuid(), page: z.number().int().min(0).max(100000) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).customerDetails(
        context.supabase,
        context.userId,
        data.id,
        data.page,
      ),
    ),
  );
export const assignmentSearchFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { q: string; page: number }) =>
    z.object({ q: z.string().max(100), page: z.number().int().min(0).max(100000) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).assignmentSearch(
        context.supabase,
        context.userId,
        data.q,
        data.page,
      ),
    ),
  );

export const changeHolderFn = createServerFn({ method: "POST" })
  .middleware([operationPin("assignment")])
  .inputValidator((i: z.input<typeof holderChangeSchema>) => holderChangeSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).changeHolder(context.supabase, context.userId, data),
    ),
  );
export const linkedLinesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; page: number;chipId?:string }) =>
    z.object({ id: z.string().uuid(), chipId:z.string().uuid().optional(), page: z.number().int().min(0).max(100000) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).linkedLines(
        context.supabase,
        context.userId,
        data.id,
        data.page,data.chipId,
      ),
    ),
  );

export const customerIdentityFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).customerIdentity(
        context.supabase,
        context.userId,
        data.id,
      ),
    ),
  );

/** Contadores do topo da tela de Clientes. */
export const clientesResumoFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("clientes_resumo" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        total: number;
        ativos: number;
        carteira: number;
        pending_modes: number;
        alertas: number;
        reativados: number;
        desativados: number;
        chips: number;
        rastreadores: number;
        airtags: number;
        com_rastreador: number;
        com_airtag: number;
        com_chip: number;
        sem_chip: number;
        novos_mes: number;
      };
    }),
  );

/** "Este IMEI já está em outro chip?" — só avisa, não bloqueia. */
export const imeiEmUsoFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { imei: string; chip?: string | null }) =>
    z.object({ imei: z.string().max(32), chip: z.string().uuid().nullable().optional() }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc(
        "imei_em_uso" as never,
        {
          p_imei: data.imei,
          p_chip: data.chip ?? null,
        } as never,
      );
      if (error) throw new Error(error.message);
      return r as unknown as {
        em_uso: number;
        chips: {
          iccid: string;
          msisdn: string | null;
          status: string;
          cliente: string | null;
          fornecedor: string | null;
          operadora: string | null;
        }[];
      };
    }),
  );

/** Reserva a tela deste cadastro. Devolve quem está com ela (pode ser você). */
export const claimEditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { kind: string; id: string }) =>
    z.object({ kind: z.string().min(1), id: z.string().uuid() }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc(
        "claim_edit" as never,
        {
          p_kind: data.kind,
          p_id: data.id,
          p_actor: context.userId,
        } as never,
      );
      if (error) throw new Error(error.message);
      return r as unknown as {
        livre: boolean;
        holder_id: string;
        holder_name: string;
        desde: string;
        expira_em_segundos: number;
      };
    }),
  );

/** Solta a tela ao fechar. */
export const releaseEditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { kind: string; id: string }) =>
    z.object({ kind: z.string().min(1), id: z.string().uuid() }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { error } = await context.supabase.rpc(
        "release_edit" as never,
        {
          p_kind: data.kind,
          p_id: data.id,
          p_actor: context.userId,
        } as never,
      );
      if (error) throw new Error(error.message);
      return { ok: true };
    }),
  );

/** Quem está com telas abertas agora. */
export const editingNowFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { kind?: string } | undefined) =>
    z.object({ kind: z.string().optional() }).parse(i ?? {}),
  )
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc(
        "edit_locks_now" as never,
        {
          p_kind: data.kind ?? null,
        } as never,
      );
      if (error) throw new Error(error.message);
      return r as unknown as {
        kind: string;
        id: string;
        holder: string;
        holder_id: string;
        desde: string;
        segundos: number;
      }[];
    }),
  );

export const availableStockFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (i: {
      supplier: string;
      carrier: string | null;
      q: string;
      page: number;
      status?: "ativo" | "aguardando_ativacao" | "urgente";
    }) =>
      z
        .object({
          supplier: z.string().uuid(),
          carrier: z.string().uuid().nullable(),
          status: z.enum(["ativo", "aguardando_ativacao", "urgente"]).optional(),
          q: z.string().regex(/^\d{0,32}$/),
          page: z.number().int().min(0).max(100000),
        })
        .parse(i),
  )
  .handler(({ context, data }) =>
    safeOperation(async () =>
      (await import("./customers.server")).availableStock(context.supabase, context.userId, data),
    ),
  );
export const chipOwnerFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(({ context, data }) =>
    safeOperation(async () =>
      (await import("./customers.server")).chipOwner(context.supabase, context.userId, data.id),
    ),
  );

export const customerMonthlyTotalFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).customerMonthlyTotal(
        context.supabase,
        context.userId,
        data.id,
      ),
    ),
  );

export const cancelCustomerLineFn = createServerFn({ method: "POST" })
  .middleware([operationPin("carrier")])
  .inputValidator((i: { chip: string; customer: string; revision: number; reason: string }) =>
    z
      .object({
        chip: z.string().uuid(),
        customer: z.string().uuid(),
        revision: z.number().int().positive(),
        reason: z.string().trim().min(1).max(200),
      })
      .parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./customers.server")).cancelCustomerLine(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

import { portfolio, prices } from "../customer-prices";
export const portfolioFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((id: string) => z.string().uuid().parse(id))
  .handler(async ({ context, data }) => {
    const r = await context.supabase.rpc("customer_portfolio" as never, { p_id: data } as never);
    if (r.error) throw Error("Falha ao consultar planos.");
    const { summaries } = await import("./customer-summary.server");
    return {...portfolio.parse(r.data), summary:(await summaries(context.supabase,[data]))[data]};
  });
export const pricesFn = createServerFn({ method: "POST" })
  .middleware([operationPin("always")])
  .inputValidator((i: z.input<typeof prices>) => prices.parse(i))
  .handler(async ({ context, data: d }) => {
    const r = await context.supabase.rpc(
      "update_customer_prices" as never,
      {
        p_id: d.id,
        p_items: d.items,
        p_months: d.months,
        p_due: d.due,
        p_discount: d.discount,
        p_percent: d.percent,
      } as never,
    );
    if (r.error)
      throw Error("Confira as datas, valores e vínculos. Atualize o cadastro antes de repetir.");
    return true;
  });
