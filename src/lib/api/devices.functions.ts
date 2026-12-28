import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth, requireActionPin } from "./pin-middleware";
import { requireSupabaseAuth as authenticated } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { deviceCommand, type Command, type DeviceReport } from "@/lib/device";

export const devicesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((page: number) => z.number().int().min(0).max(100000).parse(page))
  .handler(async ({ context, data }) => {
    const r = await context.supabase.rpc(
      "carblock_devices" as never,
      { op: "list", page_num: data } as never,
    );
    if (r.error) throw new Error("Não foi possível consultar os dispositivos.");
    return r.data as unknown as DeviceReport;
  });
export const deviceActionFn = createServerFn({ method: "POST" })
  .middleware([requireActionPin])
  .inputValidator((c: Command) => deviceCommand.parse(c))
  .handler(async ({ context, data }) => {
    const r = await context.supabase.rpc("carblock_devices" as never, data as never);
    if (r.error)
      throw new Error(
        "Não foi possível alterar o dispositivo. Atualize a lista e tente novamente.",
      );
    return { ok: true };
  });
export const presenceFn = createServerFn({ method: "POST" })
  .middleware([authenticated])
  .handler(async ({ context }) => {
    const { sessionState } = await import("./pin.server");
    const valid = await sessionState(context);
    if (!valid) return { valid: false, pending: 0 };
    const { data } = await context.supabase.rpc(
      "carblock_devices" as never,
      { op: "count" } as never,
    );
    return { valid: true, pending: (data as { pending?: number } | null)?.pending ?? 0 };
  });
