import { createServerFn } from "@tanstack/react-start";
import { requireActionPin, requireSupabaseAuth } from "./pin-middleware";
import type { Tag } from "@/lib/airtags";
import { z } from "zod";
export const tagsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await context.supabase.rpc("manage_airtags" as never, { p: { op: "list" } } as never);
    if (r.error) throw Error("Falha ao consultar AirTags.");
    return r.data as unknown as Tag[];
  });
const command = z.object({
  op: z.enum([
    "create",
    "edit",
    "link",
    "transfer",
    "inativa",
    "cancelada",
    "descartada",
    "excluida",
  ]),
  id: z.string().uuid().optional(),
  revision: z.number().int().optional(),
  name: z.string().max(120),
  serial: z.string().max(100),
  customer_id: z.string().uuid().nullable(),
  plan_months: z.number().int(),
  plan_due: z.string().date().nullable(),
  plan_cents: z.number().int().positive().max(2147483647).nullable(),
  keep: z.boolean(),
});
export const saveTagFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((i: z.input<typeof command>) => command.parse(i))
  .handler(async ({ context, data }) => {
    const r = await context.supabase.rpc("manage_airtags" as never, { p: data } as never);
    if (r.error)
      return {
        error:
          r.error.code === "23505"
            ? "ID de AirTag já cadastrado."
            : "Confira o cliente, o plano e a situação da AirTag. Atualize a lista e tente de novo.",
      };
    return { error: "" };
  });
