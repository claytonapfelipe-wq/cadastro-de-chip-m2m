import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const rule = z.object({
  name: z.string(),
  email: z.string(),
  staff: z.string().uuid(),
  phone: z.string(),
  categories: z
    .array(
      z.enum([
        "conferencia",
        "reativacao",
        "ativacao",
        "estoque",
        "tarefa",
        "aviso",
        "linhas",
        "mensalidade",
      ]),
    )
    .max(8),
  revision: z.number().int(),
});
export type BellRule = z.infer<typeof rule>;
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({
    op: z.literal("batch"),
    consent: z.literal(true),
    include: z.boolean(),
    daily: z.string().uuid().nullable(),
    rows: z
      .array(
        rule.omit({ name: true }).extend({ phone: z.string().regex(/^55[1-9]\d[2-9]\d{7,8}$/) }),
      )
      .min(1)
      .max(500),
  }),
]);
export const bellFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof input>) => input.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_staff_contacts" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error)
      throw Error("Confira os contatos e atualize a página se a inscrição foi alterada.");
    return z.array(rule).parse(r.data);
  });
