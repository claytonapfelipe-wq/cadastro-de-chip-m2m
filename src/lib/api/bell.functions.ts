import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const rule = z.object({
  staff: z.string().uuid(),
  phone: z.string().regex(/^55[1-9]\d{9,10}$/),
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
  rule.extend({ op: z.literal("save"), consent: z.literal(true), include: z.boolean() }),
]);
export const bellFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof input>) => input.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_bell" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error)
      throw Error("Confira os contatos e atualize a página se a inscrição foi alterada.");
    return z.array(rule).parse(r.data);
  });
