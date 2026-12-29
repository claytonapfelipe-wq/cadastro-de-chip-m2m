import { needsCarrier, needsPin, type Scope } from "../operation-policy";
import { decide } from "../decision";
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
export const operationPin = (scope: Scope) =>
  createMiddleware({ type: "function" })
    .middleware([authenticated])
    .client(async ({ next, data }) => {
      const carrier = needsCarrier(scope, data);
      if (carrier) {
        const count = (data as unknown as { chip_ids?: string[] }).chip_ids?.length ?? 1;
        const ok = await decide(
          count === 1
            ? "Já enviou o pedido de cancelamento à operadora?"
            : "Já enviou à operadora o pedido de cancelamento das " + count + " linhas?",
          (data as unknown as {send_email?:boolean}).send_email
            ? "Atenção! Você também selecionou o envio de um e-mail adicional ao fornecedor. Volte se isso duplicar o pedido."
            : "Confira a linha e o fornecedor. O prazo de 72 horas úteis começa com este registro.",
          true,
        );
        if (!ok) throw Error("Pedido não registrado. Envie à operadora antes de confirmar.");
      }
      if (!needsPin(scope, data)) return next({ sendContext: { operationPin: "", carrier } });

      const pin = await new Promise<string>((resolve, reject) => {
        const event = new CustomEvent<AskPin>("carblock:confirm", {
          cancelable: true,
          detail: { resolve, reject },
        });
        if (window.dispatchEvent(event)) reject(new Error("Abra o painel e tente novamente."));
      });
      return next({ sendContext: { operationPin: pin, carrier } });
    })
    .server(async ({ context, next, data }) => {
      const carrier = needsCarrier(scope, data);
      if (carrier && context.carrier !== true) throw Error("Confirme o envio à operadora.");
      if (!needsPin(scope, data)) {
        await (await import("./pin.server")).checkSession(context);
        return next({ context: { supabase: context.supabase } });
      }
      const headers = getRequest().headers;
      const supabase = await (
        await import("./pin.server")
      ).approve(context, context.operationPin, headers.get("authorization") ?? "", carrier);
      return next({ context: { supabase } });
    });

export const requireActionPin = operationPin("always");
