import { z } from "zod";

export const MOTIVOS_CANCELAMENTO = [
  "Cliente com pagamento em atraso",
  "Cliente vendeu o carro",
  "Troca de equipamento para 4G",
  "Cliente não quer mais o serviço",
  "Cliente contratou seguro",
  "Outro motivo",
] as const;

export const cancelamentoMotivoSchema = z.object({
  reason: z.enum(MOTIVOS_CANCELAMENTO, {
    message: "Selecione o motivo do cancelamento.",
  }),
  custom_reason: z.string().trim().max(200, "O motivo deve ter até 200 caracteres.").nullish(),
  note: z.string().trim().max(1000, "A observação deve ter até 1.000 caracteres.").nullish(),
}).superRefine((dados, ctx) => {
  if (dados.reason === "Outro motivo" && !dados.custom_reason?.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["custom_reason"],
      message: "Descreva o motivo do cancelamento.",
    });
  }
});

export function formatarJustificativaCancelamento(
  dados: z.input<typeof cancelamentoMotivoSchema>,
): string {
  const parsed = cancelamentoMotivoSchema.parse(dados);
  const motivo = parsed.reason === "Outro motivo" ? parsed.custom_reason!.trim() : parsed.reason;
  // Manter exatamente uma linha de motivo; o restante é observação livre.
  const motivoSeguro = motivo.replace(/[\r\n]+/g, " ").trim();
  if (!motivoSeguro) throw new Error("O motivo do cancelamento é obrigatório.");
  const observacao = parsed.note?.trim();
  return `Motivo: ${motivoSeguro}${observacao ? `\nObservação: ${observacao}` : ""}`;
}
