import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import { requireActiveUser } from "./suppliers.server";
import { novaOrdemSchema } from "@/lib/reseller-order-rules";
type DB=SupabaseClient<Database>;
export async function criarOrdem(c:DB,u:string,raw:z.input<typeof novaOrdemSchema>){
 await requireActiveUser(c,u);
 const d=novaOrdemSchema.parse(raw);
 const r=await c.rpc("create_reseller_service_order" as never,{
   p_reseller:d.reseller,p_date:d.date,p_title:d.title,p_location:d.location,
   p_technician:d.technician,p_notes:d.notes,p_items:d.items,
 } as never);
 if(r.error)throw new Error(r.error.message);
 return r.data as {id:string;number:number;total_cents:number};
}
export async function listarOrdens(c:DB,u:string,resellerId:string){
 await requireActiveUser(c,u);
 const r=await (c as unknown as any).from("reseller_service_orders")
   .select("id,number,reseller_id,service_date,title,location,technician,notes,items,total_cents,created_at")
   .eq("reseller_id",resellerId).order("created_at",{ascending:false}).limit(100);
 if(r.error)throw new Error(r.error.message);
 return r.data as Array<{
 id:string;number:number;reseller_id:string;service_date:string;title:string;
 location:string|null;technician:string|null;notes:string|null;items:{description:string;quantity:number;unit_cents:number}[];
 total_cents:number;created_at:string;}>;
}
