import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const input = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("list"),
    page: z.number().int().min(0).max(10000),
    filter: z.string().max(20),
  }),
  z.object({
    op: z.literal("settings"),
    enabled: z.boolean(),
    gap: z.number().int().min(3).max(120),
    start: z.string().regex(/^\d\d:\d\d$/),
    end: z.string().regex(/^\d\d:\d\d$/),
  }),
  z.object({
    op: z.literal("add"),
    customer: z.string().uuid(),
    phone: z.string().regex(/^55\d{10,11}$/),
    body: z.string().trim().min(1).max(2000),
    consent: z.literal(true),
    date: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  }),
  z.object({ op: z.literal("cancel"), id: z.string().uuid() }),
]);
const client = z.object({ id: z.string(), name: z.string(), phone: z.string() });
const output = z.object({
  settings: z.object({
    enabled: z.boolean(),
    start_at: z.string(),
    end_at: z.string(),
    gap: z.number(),
  }),
  last: z.string().nullable(),
  counts: z.record(z.string(), z.number()).nullable(),
  clients: z.array(client).nullable(),
  rows: z
    .array(
      z.object({
        id: z.string(),
        client: z.string(),
        phone: z.string(),
        due: z.string(),
        state: z.string(),
        body: z.string(),
        author: z.string(),
        detail: z.string().nullable(),
        attempted: z.string().nullable(),
      }),
    )
    .nullable(),
});
export const messagesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof input>) => input.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.op === "settings" && data.enabled) {
      const { whatsappConnection } = await import("./whatsapp.server");
      const status = await whatsappConnection(
        context.supabase,
        supabaseAdmin,
        context.userId,
        "status",
      );
      if (!["wapi", "wappfly"].includes(status.provider))
        throw Error("Provedor sem agendamento configurado.");
      await whatsappConnection(
        context.supabase,
        supabaseAdmin,
        context.userId,
        "verify",
        undefined,
        status.provider,
      );
    }
    const result = await supabaseAdmin.rpc(
      "msg_admin" as never,
      { uid: context.userId, p: data } as never,
    );
    if (result.error)
      throw Error(
        result.error.code === "23505"
          ? "Mensagem já agendada para este telefone e horário."
          : "Não foi possível concluir. Confira o cliente, a data futura, os horários e o estado da mensagem.",
      );
    return output.parse(result.data);
  });
