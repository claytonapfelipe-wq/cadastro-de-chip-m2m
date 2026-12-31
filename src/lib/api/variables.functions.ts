import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const kind = z.enum(["cliente", "revendedor"]);
const code = z.string().regex(/^[a-z][a-z0-9_]{1,47}$/);
const variable = z.object({
  kind,
  code,
  title: z.string().trim().min(1).max(80),
  mode: z.enum(["campo", "texto", "quantidade", "soma", "lista"]),
  source: z.enum(["nome", "telefone", "email", "documento", "chips", "placas", "mensal", "venda"]),
  filter: z.enum([
    "todos",
    "ativo",
    "cancelado",
    "inativo",
    "em_cancelamento",
    "aguardando_ativacao",
    "reativacao_solicitada",
  ]),
  pattern: z.string().max(1000),
  separator: z.enum(["linha", "bloco", "virgula"]),
  active: z.boolean(),
  revision: z.number().int().nonnegative(),
});
export type Variable = z.infer<typeof variable>;
const recipient = z.string().uuid();
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({ op: z.literal("save"), variable }),
  z.object({ op: z.literal("preview"), variable, recipient }),
  z.object({ op: z.literal("resolve"), kind, recipient, body: z.string().max(2200) }),
  z.object({ op: z.literal("history"), kind, code }),
]);
export const variablesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof input>) => input.parse(v))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_variables" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error)
      throw Error(
        r.error.code === "23505"
          ? "Já existe uma variável com essa chave na categoria."
          : "Confira os campos e a versão da variável. Atualize a página se outra pessoa a editou.",
      );
    return {
      items: data.op === "list" || data.op === "save" ? z.array(variable).parse(r.data) : [],
      values:
        data.op === "resolve" ? z.record(z.string(), z.string().nullable()).parse(r.data) : {},
      preview:
        data.op === "preview"
          ? z.object({ value: z.string().nullable() }).parse(r.data).value
          : null,
      history:
        data.op === "history"
          ? z
              .array(z.object({ created_at: z.string(), author: z.string().nullable(), variable }))
              .parse(r.data)
          : [],
    };
  });
