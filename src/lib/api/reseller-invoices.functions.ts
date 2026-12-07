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
