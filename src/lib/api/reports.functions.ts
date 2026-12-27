import { invoiceSchema, type Invoice } from "@/lib/invoice";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { reportFilter, type Filter } from "@/lib/reports";

export const prepareReportFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: Filter) => reportFilter.parse(raw))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return (await import("./reports.server")).prepareReport(
      context.supabase,
      supabaseAdmin,
      context.userId,
      data,
    );
  });

export const reviewInvoiceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Invoice) => invoiceSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return (await import("./reports.server")).reviewInvoice(
      context.supabase,
      supabaseAdmin,
      context.userId,
      data,
    );
  });
