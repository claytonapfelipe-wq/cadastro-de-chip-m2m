import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import {
  saveResellerSchema,
  resellerCountSchema,
  previewResellerCountSchema,
} from "@/lib/reseller-contracts";

export const resellersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).listResellers(context.supabase, context.userId),
    ),
  );

export const saveResellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof saveResellerSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).saveReseller(context.supabase, context.userId, data),
    ),
  );

export const previewResellerCountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof previewResellerCountSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).previewResellerCount(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );

export const saveResellerCountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof resellerCountSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./resellers.server")).saveResellerCount(context.supabase, context.userId, data),
    ),
  );

/* ---------------------------------------------------------------------
 * Linhas por revendedor e relatório mensal (15/12/2026)
 * ------------------------------------------------------------------- */

export const resellerLinesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("reseller_lines_summary" as never, {
        p_reseller: null,
      } as never);
      if (error) throw new Error(error.message);
      return data as unknown as import("@/lib/reseller-report-types").ResellerLinesSummary[];
    }),
  );

export const resellerMonthlyReportFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { resellerId: string; competence: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("reseller_monthly_report" as never, {
        p_reseller: data.resellerId,
        p_competence: data.competence,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as import("@/lib/reseller-report-types").MonthlyReport;
    }),
  );

/**
 * Envia o relatório mensal por e-mail, com o arquivo anexado.
 *
 * O anexo chega em base64; quem monta o arquivo é a tela (xlsx ou PDF) e quem
 * entrega à ponte é o banco, que tem a senha do SMTP no cofre.
 */
export const enviarRelatorioFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { resellerId: string; competence: string; anexos: { filename: string; content: string; encoding: "base64" }[]; assunto?: string; texto?: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("send_reseller_report_email" as never, {
        p_reseller: data.resellerId,
        p_competence: data.competence,
        p_anexos: data.anexos,
        p_assunto: data.assunto ?? null,
        p_texto: data.texto ?? null,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as { ok: boolean; para: string; total_cents: number };
    }),
  );

/**
 * Fecha a contagem do mês com o retrato completo (15/12/2026).
 *
 * Os chips NÃO são digitados: são contados do cadastro. O retrato guarda
 * veículos e valor, chips ativos e valor, serviços, cancelamentos e o total,
 * para a fatura não "andar" quando o cadastro muda depois do fechamento.
 */
export const fecharContagemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { resellerId: string; competence: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("reseller_count_snapshot" as never, {
        p_reseller: data.resellerId,
        p_competence: data.competence,
      } as never);
      if (error) throw new Error(error.message);
      return r as unknown as {
        veiculos: number;
        valor_veiculos_cents: number;
        minimo_aplicado: boolean;
        minimo_cents: number;
        chips_ativos: number;
        valor_unitario_chip_cents: number;
        valor_chips_cents: number;
        servicos_cents: number;
        cancelamentos: number;
        valor_cancelamentos_cents: number;
        total_cents: number;
      };
    }),
  );
