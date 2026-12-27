import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const qualityFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    (await import("./quality.server")).quality(context.supabase, context.userId),
  );
const item = z.object({ id: z.string().uuid(), type: z.enum(["chip", "customer"]) });
export const qualityItemFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof item>) => item.parse(input))
  .handler(async ({ context, data }) =>
    (await import("./quality.server")).qualityItem(context.supabase, context.userId, data),
  );
