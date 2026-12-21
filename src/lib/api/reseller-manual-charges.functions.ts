import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import {
 registrarCobrancaInternaSchema,quitarCobrancaInternaSchema,listarCobrancasInternasSchema
} from "@/lib/reseller-manual-charges-rules";
import type { z } from "zod";

export const listResellerManualChargesFn=createServerFn({method:"GET"})
 .middleware([requireSupabaseAuth])
 .inputValidator((i:z.input<typeof listarCobrancasInternasSchema>)=>listarCobrancasInternasSchema.parse(i))
 .handler(({data,context})=>safeOperation(async()=>(
  await import("./reseller-manual-charges.server")).listManualCharges(context.supabase,context.userId,data.reseller)
 ));
export const recordResellerManualChargeFn=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((i:z.input<typeof registrarCobrancaInternaSchema>)=>registrarCobrancaInternaSchema.parse(i))
 .handler(({data,context})=>safeOperation(async()=>(
  await import("./reseller-manual-charges.server")).recordManualCharge(context.supabase,context.userId,data)
 ));
export const markResellerManualChargePaidFn=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((i:z.input<typeof quitarCobrancaInternaSchema>)=>quitarCobrancaInternaSchema.parse(i))
 .handler(({data,context})=>safeOperation(async()=>(
  await import("./reseller-manual-charges.server")).markManualChargePaid(context.supabase,context.userId,data)
 ));
