import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
export const whatsappFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      operation: "connect" | "status" | "verify" | "test";
      expected?: string;
      provider?: string;
    }) =>
      z
        .object({
          operation: z.enum(["connect", "status", "verify", "test"]),
          provider: z.enum(["zernio", "evolution", "wappfly", "wapi"]).optional(),
          expected: z
            .string()
            .regex(/^\d{4}$/)
            .optional(),
        })
        .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { whatsappConnection } = await import("./whatsapp.server");
    return whatsappConnection(
      context.supabase,
      supabaseAdmin,
      context.userId,
      data.operation,
      data.expected,
      data.provider,
    );
  });
