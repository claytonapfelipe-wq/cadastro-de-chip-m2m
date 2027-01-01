import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { operationPin } from "./pin-middleware";
import { teamFeatures } from "../user-rules";
const input = z
  .object({
    op: z.enum([
      "access",
      "admin",
      "permissions",
      "approve",
      "models",
      "history",
      "search",
      "preview",
      "send",
    ]),
    target: z.string().uuid().optional(),
    blocked: z
      .array(z.string().refine((f) => Object.hasOwn(teamFeatures, f)))
      .max(7)
      .optional(),
    approved: z.boolean().optional(),
    revision: z.number().int().optional(),
    model: z.string().uuid().optional(),
    recipient: z.string().uuid().optional(),
    q: z.string().max(100).optional(),
    body: z.string().max(4000).optional(),
    subject: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    consent: z.boolean().optional(),
  })
  .strict();
export type TeamInput = z.infer<typeof input>;
export const teamFn = createServerFn({ method: "POST" })
  .middleware([operationPin("team")])
  .inputValidator((p: TeamInput) => input.parse(p))
  .handler(async ({ context, data }) => {
    const { teamOperation } = await import("./core.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return teamOperation(context.supabase, supabaseAdmin, context.userId, data);
  });
