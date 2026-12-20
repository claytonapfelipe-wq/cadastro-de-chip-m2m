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
