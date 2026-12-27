import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { changeSchema, type Change } from "@/lib/disputes";
export const disputeHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return (await import("./disputes.server")).disputeHistory(
      context.supabase,
      supabaseAdmin,
      context.userId,
    );
  });
export const saveDisputeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Change) => changeSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return (await import("./disputes.server")).saveDispute(
      context.supabase,
      supabaseAdmin,
      context.userId,
      data,
    );
  });
