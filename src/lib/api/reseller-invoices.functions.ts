import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import {
  generateInvoiceSchema,
  closeCompetenceSchema,
  markPaidSchema,
} from "@/lib/reseller-contracts";

const competenceOnly = z
  .object({ competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
  .strict();
const invoiceOnly = z.object({ invoice: z.string().uuid() }).strict();
const resellerOnly = z.object({ reseller: z.string().uuid() }).strict();

export const resellerCycleFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof competenceOnly>) => competenceOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).resellerCycle(
        context.supabase,
        context.userId,
        data.competence,
      ),
    ),
  );

export const generateInvoiceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof generateInvoiceSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).generateInvoice(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const closeCompetenceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof closeCompetenceSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).closeCompetence(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const markInvoicePaidFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof markPaidSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).markInvoicePaid(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const invoiceDetailFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof invoiceOnly>) => invoiceOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).invoiceDetail(
        context.supabase,
        context.userId,
        data.invoice,
      ),
    ),
  );

export const invoiceListFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof competenceOnly>) => competenceOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).invoiceList(
        context.supabase,
        context.userId,
        data.competence,
      ),
    ),
  );

export const resellerInvoicesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof resellerOnly>) => resellerOnly.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./reseller-invoices.server")).resellerInvoices(
        context.supabase,
        context.userId,
        data.reseller,
      ),
    ),
  );

/**
 * Fechar a fatura de UM revendedor gerando a ordem de serviço.
 * É o botão do mês: congela valores e monta o documento com entradas,
 * saídas, chips ativos, cancelamentos com taxa e serviços.
 */
export const closeResellerInvoiceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { reseller: string; competence: string }) =>
    z.object({ reseller: z.string().uuid(), competence: z.string().regex(/^\d{4}-\d{2}$/) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("close_reseller_invoice" as never, {
        p_reseller: data.reseller,
        p_competence: data.competence,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        ok: boolean;
        invoice: string;
        ordem_servico: {
          revendedor: string;
          competencia: string;
          total_cents: number;
          itens: {
            tipo: string;
            titulo: string;
            quantidade: number;
            unit_cents?: number;
            total_cents: number;
            faixas?: { faixa: string; quantidade: number; unit_cents: number; total_cents: number }[];
            observacao?: string;
          }[];
        };
      };
    }),
  );
