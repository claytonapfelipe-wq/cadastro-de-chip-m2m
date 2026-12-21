import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import { novaOrdemSchema } from "@/lib/reseller-order-rules";
export const createResellerServiceOrderFn=createServerFn({method:"POST"})
.middleware([requireSupabaseAuth]).inputValidator((i:z.input<typeof novaOrdemSchema>)=>novaOrdemSchema.parse(i))
.handler(({data,context})=>safeOperation(async()=>
 (await import("./reseller-service-orders.server")).criarOrdem(context.supabase,context.userId,data)
));
export const listResellerServiceOrdersFn=createServerFn({method:"GET"})
.middleware([requireSupabaseAuth])
.inputValidator((i:{reseller:string})=>z.object({reseller:z.string().uuid()}).parse(i))
.handler(({data,context})=>safeOperation(async()=>
 (await import("./reseller-service-orders.server")).listarOrdens(context.supabase,context.userId,data.reseller)
));
