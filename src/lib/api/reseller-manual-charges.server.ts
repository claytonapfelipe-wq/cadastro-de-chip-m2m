import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import { requireActiveUser } from "./suppliers.server";
import {
 registrarCobrancaInternaSchema,quitarCobrancaInternaSchema
} from "@/lib/reseller-manual-charges-rules";
type DB=SupabaseClient<Database>;
export type ManualCharge={
 id:string;number:number;reseller_id:string;competence:string;reference:string|null;
 description:string;total_cents:number;due_date:string;status:"aberta"|"paga";
 paid_cents:number;paid_at:string|null;notes:string|null;created_at:string;
};
export async function listManualCharges(c:DB,u:string,reseller:string):Promise<ManualCharge[]>{
 await requireActiveUser(c,u);
 const r=await (c as unknown as any).from("reseller_manual_charges")
  .select("id,number,reseller_id,competence,reference,description,total_cents,due_date,status,paid_cents,paid_at,notes,created_at")
  .eq("reseller_id",reseller).order("created_at",{ascending:false}).limit(500);
 if(r.error)throw new Error(r.error.message);
 return r.data as ManualCharge[];
}
export async function recordManualCharge(c:DB,u:string,raw:z.input<typeof registrarCobrancaInternaSchema>){
 await requireActiveUser(c,u);
 const d=registrarCobrancaInternaSchema.parse(raw);
 const r=await c.rpc("record_reseller_manual_charge" as never,{
  p_reseller:d.reseller,p_competence:d.competence,p_description:d.description,
  p_total_cents:d.amount_cents,p_due_date:d.due_date,p_reference:d.reference||null,p_notes:d.notes||null,
 } as never);
 if(r.error)throw new Error(r.error.message);
 return r.data as {id:string;number:number;status:string};
}
export async function markManualChargePaid(c:DB,u:string,raw:z.input<typeof quitarCobrancaInternaSchema>){
 await requireActiveUser(c,u);
 const d=quitarCobrancaInternaSchema.parse(raw);
 const r=await c.rpc("pay_reseller_manual_charge" as never,{p_charge:d.charge,p_notes:d.notes||null} as never);
 if(r.error)throw new Error(r.error.message);
 return r.data as {id:string;status:string;paid_cents:number};
}
