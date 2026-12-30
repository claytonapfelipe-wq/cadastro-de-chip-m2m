import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { customerSummary, type Summary } from "../customer-summary";

export async function summaries(
  db: SupabaseClient<Database>,
  ids: string[],
): Promise<Record<string, Summary>> {
  if (!ids.length) return {};
  const result = await db.rpc("customer_summaries" as never, { p_ids: ids } as never);
  if (result.error) throw Error("Não foi possível consultar os totais dos clientes.");
  return z.record(z.string(), customerSummary).parse(result.data);
}
