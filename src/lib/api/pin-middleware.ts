import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth as authenticated } from "@/integrations/supabase/auth-middleware";

export const requireSupabaseAuth = createMiddleware({ type: "function" })
  .middleware([authenticated])
  .server(async ({ context, next }) => {
    await (await import("./pin.server")).checkSession(context);
    return next();
  });

export type AskPin = { resolve: (pin: string) => void; reject: (e: Error) => void };
export const requireActionPin = createMiddleware({ type: "function" })
  .middleware([authenticated])
  .client(async ({ next }) => {
    const pin = await new Promise<string>((resolve, reject) => {
      const event = new CustomEvent<AskPin>("carblock:confirm", {
        cancelable: true,
        detail: { resolve, reject },
      });
      if (window.dispatchEvent(event)) reject(new Error("Abra o painel e tente novamente."));
    });
    return next({ sendContext: { operationPin: pin } });
  })
  .server(async ({ context, next }) => {
    const headers = getRequest().headers;
    const supabase = await (
      await import("./pin.server")
    ).approve(context, context.operationPin, headers.get("authorization") ?? "");
    return next({ context: { supabase } });
  });
