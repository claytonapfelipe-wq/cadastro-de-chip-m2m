import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Resultado da busca global do topo. */
export const buscaGlobalSchema = z.object({
  termo: z.string(),
  chips: z.array(
    z.object({
      id: z.string(),
      iccid: z.string(),
      msisdn: z.string().nullable(),
      imei: z.string().nullable(),
      vehicle_plate: z.string().nullable(),
      vehicle_model: z.string().nullable(),
      status: z.string(),
      operadora: z.string(),
      fornecedor: z.string(),
      cliente: z.string(),
    }),
  ),
  clientes: z.array(
    z.object({
      id: z.string(),
      nome: z.string(),
      document: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      active: z.boolean(),
      linhas: z.number(),
    }),
  ),
  revendedores: z.array(
    z.object({
      id: z.string(),
      nome: z.string(),
      legal_name: z.string().nullable(),
      document: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      active: z.boolean(),
      linhas: z.number(),
    }),
  ),
});
export type BuscaGlobal = z.infer<typeof buscaGlobalSchema>;

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const { AppError } = await import("./core.server");
    if (e instanceof AppError) throw new Error(e.message);
    if (e instanceof z.ZodError) throw new Error(e.issues[0]?.message ?? "Dados inválidos.");
    console.error("[busca]", e instanceof Error ? e.message : "erro");
    throw new Error(
      e instanceof Error && e.message ? e.message : "Não foi possível buscar. Tente de novo.",
    );
  }
}

/**
 * Busca global: ICCID e número da linha, IMEI, placa do veículo, nome,
 * e-mail, CPF/CNPJ e telefone de cliente e revendedor.
 */
export const buscaGlobalFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { q: string }) => i)
  .handler(({ data, context }) =>
    run(async () => {
      const termo = (data.q ?? "").trim();
      if (termo.length < 2) return buscaGlobalSchema.parse({ termo, chips: [], clientes: [], revendedores: [] });
      const { data: r, error } = await context.supabase.rpc("busca_global" as never, {
        p_q: termo,
        p_limit: 6,
      } as never);
      if (error) throw new Error(error.message);
      return buscaGlobalSchema.parse(r);
    }),
  );
