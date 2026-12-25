import { z } from "zod";
const result = z.object({
  push: z.boolean(),
  defaults: z.unknown(),
  tasks: z.record(z.string(), z.object({ minutes: z.number(), high: z.boolean() })),
});
export async function syncReminders(id: string, change: Record<string, unknown> = {}) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user.id !== id) return null;
    const { data, error } = await supabase.rpc(
      "reminder_sync" as never,
      { p_change: change } as never,
    );
    return error ? null : result.parse(data);
  } catch {
    return null;
  }
}
