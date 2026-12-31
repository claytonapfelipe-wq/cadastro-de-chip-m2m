import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";

const iccid = z.string().trim().min(1).max(50);
const input = z.union([
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("find"), iccid }),
  z.object({
    action: z.literal("register"),
    iccid,
    id: z.string().uuid(),
    revision: z.number().int(),
    recipient: z.string().uuid(),
    kind: z.enum(["cliente", "revendedor"]),
    operation: z.enum(["cancelamento", "reativação"]),
    fee: z.number().int().nonnegative(),
  }),
  z.object({
    action: z.enum(["retry", "close"]),
    id: z.string().uuid(),
    attempts: z.number().int(),
  }),
]);
const text = z.string().nullable();
const output = z.object({
  price: z.number().optional(),
  chip: z
    .object({
      id: z.string(),
      revision: z.number(),
      owner: text,
      kind: z.enum(["cliente", "revendedor"]),
      line: text,
      status: z.string(),
      imei: text,
      vehicle: text,
      plate: text,
    })
    .optional(),
  rows: z
    .array(
      z.object({
        id: z.string(),
        operation: z.string(),
        iccid: z.string(),
        line: z.string(),
        person: z.string(),
        fee: z.number(),
        cost: z.number().nullable(),
        stage: z.string(),
        attempts: z.number(),
        closed: z.boolean(),
        result: text,
      }),
    )
    .optional(),
});
export const lineNoticesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof input>) => input.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_lines" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error)
      throw Error(
        r.error.code === "23505"
          ? "Já existe um pedido aberto para esta linha."
          : data.action === "find"
            ? "Confira o ICCID. É necessário identificar uma única linha."
            : "Confira o vínculo, a situação da linha e a taxa. Consulte a linha novamente.",
      );
    return output.parse(data.action === "find" ? { chip: r.data } : r.data);
  });
