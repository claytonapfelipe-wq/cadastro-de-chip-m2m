import { financialFilter, type FinancialFilter } from "@/lib/financial-lines";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Somente leitura. A mesma autenticacao das demais rotas operacionais. */
export const dashboardIndicadoresFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    (await import("./dashboard-indicadores.server")).dashboardIndicadores(
      context.supabase, context.userId,
    ),
  );

export const financialLinesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: FinancialFilter) => financialFilter.parse(input))
  .handler(async ({ context, data }) =>
    (await import("./dashboard-indicadores.server")).financialLines(
      context.supabase,
      context.userId,
      data,
    ),
  );
