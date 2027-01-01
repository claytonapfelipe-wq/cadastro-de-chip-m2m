import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const model = z.object({
  line_event: z.string().nullish(),
  id: z.string().uuid(),
  revision: z.number().int(),
  name: z.string().trim().min(1).max(90),
  kind: z.enum(["cliente", "revendedor", "equipe", "fatura"]),
  subject: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(2000),
  active: z.boolean(),
});
const input = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("list"),
    page: z.number().int().min(0).max(10000),
    filter: z.string().max(20),
  }),
  z.object({
    op: z.literal("settings"),
    enabled: z.boolean(),
    days: z.array(z.number().int().min(1).max(5)).min(1).max(5),
    gap: z.number().int().min(3).max(120),
    start: z.string().regex(/^\d\d:\d\d$/),
    end: z.string().regex(/^\d\d:\d\d$/),
  }),
  z.object({
    op: z.literal("add"),
    recipient: z.string().uuid(),
    model: z.string().uuid(),
    revision: z.number().int(),
    email: z.string().email(),
    subject: z.string().max(200),
    phone: z.string().regex(/^55\d{10,11}$/),
    body: z.string().trim().min(1).max(2000),
    consent: z.literal(true),
    date: z
      .string()
      .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
      .nullable(),
  }),
  model.partial({ id: true, revision: true }).extend({ op: z.literal("save") }),
  z.object({
    op: z.literal("alert"),
    model: z.string().uuid(),
    recipient: z.string().uuid(),
    phone: z.string().regex(/^55\d{10,11}$/),
    enabled: z.boolean(),
  }),
  z.object({ op: z.literal("cancel"), id: z.string().uuid() }),
]);
const client = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string().nullish(),
  email: z.string().nullish(),
  kind: z.string(),
  vars: z.record(z.string(), z.string().nullable()),
});
const output = z.object({
  models: z.array(model),
  alerts: z.array(z.object({ model: z.string(), staff: z.string(), phone: z.string() })),
  settings: z.object({
    enabled: z.boolean(),
    days: z.array(z.number().int().min(1).max(5)).min(1).max(5),
    start_at: z.string(),
    end_at: z.string(),
    gap: z.number(),
  }),
  last: z.string().nullable(),
  recent: z
    .array(
      z.object({
        id: z.string(),
        client: z.string(),
        state: z.string(),
        detail: z.string().nullable(),
        attempted: z.string(),
      }),
    )
    .optional(),
  counts: z.record(z.string(), z.number()).nullable(),
  clients: z.array(client).nullable(),
  rows: z
    .array(
      z.object({
        id: z.string(),
        client: z.string(),
        email: z.string().nullable(),
        subject: z.string().nullable(),
        phone: z.string().nullable(),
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
      if (status.provider !== "wapi") throw Error("Confira a conexão da W-API.");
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
          ? "Nome de modelo ou agendamento já existente."
          : "Atualize a página e confira os contatos, o modelo, as variáveis e o horário.",
      );
    return output.parse(result.data);
  });

const storageInput = z.union([
  z.object({ mb: z.number().int().positive().max(2000000000).nullable() }).strict(),
  z
    .object({
      model: z.string().uuid(),
      policy: z.enum(["festa", "financeiro", "relatorio", "preservar"]).nullable(),
    })
    .strict(),
  z.object({}).strict(),
]);
export const storageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof storageInput>) => storageInput.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_storage" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error) throw Error("Não foi possível consultar o armazenamento.");
    return z
      .object({
        db: z.number(),
        used: z.number(),
        mb: z.number().nullable(),
        eligible: z.number(),
        counts: z.object({ pending: z.number(), cancel: z.number(), resume: z.number() }),
        runs: z.array(z.object({ ran: z.string(), cleaned: z.number(), bytes: z.number() })),
        models: z.array(
          z.object({ id: z.string(), name: z.string(), policy: z.string().nullable() }),
        ),
      })
      .parse(r.data);
  });
