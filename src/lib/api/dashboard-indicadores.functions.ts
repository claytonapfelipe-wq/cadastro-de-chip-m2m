import {batchSchema,type LineBatch} from "../financial-lines";
import { financeMonth } from "../company-finance";
import { classification,type Classification, financialFilter, type FinancialFilter } from "@/lib/financial-lines";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "./pin-middleware";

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

export const companyFinanceFn=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .inputValidator((month:string)=>financeMonth.parse(month))
  .handler(async({context,data})=>
    (await import("./dashboard-indicadores.server")).companyFinance(context.supabase,context.userId,data));

export const financialPendingFn=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context})=>
    (await import("./dashboard-indicadores.server")).financialPending(context.supabase,context.userId));

export const classifyLineFn=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((input:Classification)=>classification.parse(input))
 .handler(async({context,data})=>(await import("./dashboard-indicadores.server")).classifyLine(context.supabase,context.userId,data));

export const classifyBatchFn=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((input:LineBatch)=>batchSchema.parse(input))
 .handler(async({context,data})=>(await import("./dashboard-indicadores.server")).classifyBatch(context.supabase,context.userId,data));
