import { messagingPhone } from "@/lib/messaging-phone";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
const id = z.string().uuid();
const body = z.string().trim().min(1).max(2000);
const draft = {
  mixed: z.boolean().optional(),
  body,
  subject: z.string().trim().min(1).max(160),
  model: id,
  revision: z.number().int(),
  ids: z.array(id).min(1).max(2000),
};
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({ op: z.literal("cancel"), id }),
  z.object({ op: z.literal("outside"), id, enabled: z.boolean(), consent: z.literal(true) }),
  z.object({
    op: z.literal("sample"),
    request: id,
    email: z.string().email().max(254).optional(),
    phone: z
      .string()
      .transform(messagingPhone)
      .pipe(z.string().regex(/^55[1-9]\d{9,10}$/)),
    body,
    consent: z.literal(true),
  }),
  z.object({ op: z.literal("preview"), ...draft }),
  z.object({
    op: z.literal("schedule"),
    ...draft,
    id,
    title: z.string().trim().min(1).max(100),
    date: z
      .string()
      .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
      .nullable(),
    snapshot: z.string().length(32),
    consent: z.literal(true),
  }),
]);
const row = z.object({
  id,
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  reason: z.string().nullable(),
  body: z.string().nullable(),
  subject: z.string().nullable(),
});
const campaign = z.object({
  outside: z.boolean().optional(),
  timing: z.object({ reason: z.string(), opening: z.string().optional() }).nullish(),
  id,
  title: z.string(),
  author: z.string(),
  due: z.string(),
  total: z.number(),
  pending: z.number(),
  sent: z.number(),
  errors: z.number(),
  cancelled: z.number(),
});
export const campaignFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: z.infer<typeof input>) => input.parse(x))
  .handler(async ({ context, data }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc(
      "msg_campaign" as never,
      { uid: context.userId, p: data } as never,
    );
    if (r.error)
      throw Error(
        data.op === "sample"
          ? "Resultado incerto. Confira o WhatsApp antes de repetir."
          : r.error.code === "23505"
            ? "Agendamento já registrado. Confira o histórico."
            : "Revise os cadastros, a data e o modelo e gere uma nova prévia.",
      );
    return {
      campaigns: data.op === "list" ? z.array(campaign).parse(r.data) : [],
      preview:
        data.op === "preview"
          ? z.object({ rows: z.array(row), snapshot: z.string() }).parse(r.data)
          : null,
      state: data.op === "sample" ? z.object({ state: z.string() }).parse(r.data).state : "",
      http:
        data.op === "sample"
          ? (z.object({ http: z.number().nullish() }).parse(r.data).http ?? null)
          : null,
      mail:
        data.op === "sample"
          ? (z.object({ mail: z.string().nullish() }).parse(r.data).mail ?? null)
          : null,
      count:
        data.op === "schedule" || data.op === "cancel"
          ? z.object({ count: z.number() }).parse(r.data).count
          : 0,
    };
  });

export const recentSamplesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireActiveAdmin } = await import("./core.server");
    await requireActiveAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("audit_log")
      .select("created_at,after_data")
      .eq("entity_type", "whatsapp")
      .eq("action", "amostra_whatsapp")
      .gte("created_at", new Date(Date.now() - 5 * 86400000).toISOString())
      .order("created_at", { ascending: false })
      .limit(5);
    if (error) throw Error("Não foi possível consultar os testes.");
    return (data ?? []).map((x) => {
      const item = z
        .object({
          final: z.string().regex(/^\d{4}$/),
          resultado: z.string(),
          email: z.string().nullish(),
        })
        .parse(x.after_data);
      return {
        time: x.created_at,
        phone: item.final,
        state: item.resultado,
        mail: item.email ?? null,
      };
    });
  });
