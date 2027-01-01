import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { operationPin } from "./pin-middleware";
const schema = z.record(z.string(), z.union([z.string().max(120), z.number(), z.null()]));
export const fleetFn = createServerFn({ method: "POST" })
  .middleware([operationPin("fleet")])
  .inputValidator((p: z.infer<typeof schema>) => schema.parse(p))
  .handler(async ({ context, data: p }) => {
    if (
      !["list", "catalog", "save", "stage", "progress", "createModel", "editModel"].includes(
        String(p["op"]),
      )
    ) {
      const { requireActiveAdmin } = await import("./core.server");
      await requireActiveAdmin(context.supabase, context.userId);
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("fleet", { uid: context.userId, p });
    if (error)
      throw Error(
        error.code === "23505"
          ? p["op"] === "createModel" || p["op"] === "editModel"
            ? "Nome já utilizado por um modelo ou variante."
            : "Identificador já cadastrado."
          : error.message.startsWith("Identificador")
            ? error.message
            : "Confira os dados e as permissões da frota.",
      );
    return data;
  });
