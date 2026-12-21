import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import { novoCarneSchema, pagarParcelaSchema } from "@/lib/reseller-finance-rules";

export const resellerFinanceSummaryFn=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:{competence:string})=>z.object({competence:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)}).parse(x))
  .handler(({data,context})=>safeOperation(async()=>
    (await import("./reseller-finance.server")).resumoFinanceiroRevendedores(context.supabase,context.userId,data.competence)
  ));

export const resellerInstallmentsFn=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:{reseller:string})=>z.object({reseller:z.string().uuid()}).parse(x))
  .handler(({data,context})=>safeOperation(async()=>
    (await import("./reseller-finance.server")).listarCarnes(context.supabase,context.userId,data.reseller)
  ));

export const createResellerInstallmentFn=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:z.input<typeof novoCarneSchema>)=>novoCarneSchema.parse(x))
  .handler(({data,context})=>safeOperation(async()=>
    (await import("./reseller-finance.server")).criarCarne(context.supabase,context.userId,data)
  ));

export const payResellerInstallmentFn=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:z.input<typeof pagarParcelaSchema>)=>pagarParcelaSchema.parse(x))
  .handler(({data,context})=>safeOperation(async()=>
    (await import("./reseller-finance.server")).pagarParcela(context.supabase,context.userId,data)
  ));
