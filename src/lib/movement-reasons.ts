import { z } from "zod";

export const movementReasons = {
  chip_replacement: ["Defeito no chip","Falha de comunicação","Linha não permitiu reativação","Linha cancelada e não recuperada","Substituição preventiva por chip novo","Troca de operadora","Troca de fornecedor","Problema de cobertura","Chip perdido ou danificado","Erro de cadastro","Outros"],
  tracker_replacement: ["Defeito no rastreador","Equipamento queimado","Equipamento descartado","Atualização de tecnologia 2G para 4G","Substituição em garantia","Falha de comunicação","Equipamento perdido ou furtado","Troca de modelo","Reaproveitamento de equipamento","Correção de IMEI cadastrado","Outros"],
  vehicle_change: ["Cliente trocou de veículo","Cliente vendeu o veículo anterior","Transferência entre veículos da frota","Reaproveitamento do rastreador","Veículo sinistrado","Correção de placa","Correção de modelo","Outros"],
  holder_change: ["Venda do veículo","Transferência para familiar","Alteração de proprietário","Transferência entre empresas","Transferência para revendedor","Mudança de responsável financeiro","Erro de vinculação","Outros"],
  chip_cancellation: ["Cancelamento solicitado pelo cliente","Inadimplência","Defeito no chip","Substituição de chip","Linha sem utilização","Troca de operadora","Troca de fornecedor","Perda ou furto","Redução de custos","Encerramento de contrato","Outros"],
  chip_reactivation: ["Cliente solicitou retorno do serviço","Regularização de inadimplência","Reaproveitamento da linha","Cancelamento solicitado por engano","Retorno de veículo à operação","Outros"],
  customer_cancellation: ["Solicitação do cliente","Venda do veículo","Inadimplência","Encerramento de contrato","Encerramento das atividades da empresa","Insatisfação com o serviço","Mudança de prestador de serviço","Cadastro duplicado","Outros"],
  chip_unlink: ["Retorno ao estoque","Substituição de chip","Retirada do rastreador","Cancelamento do serviço","Transferência para outro cliente","Equipamento em manutenção","Erro de vinculação","Outros"],
  retirement: ["Defeito irreparável","Perda do equipamento","Furto ou roubo","Descarte definitivo","Equipamento não recuperado","Tecnologia descontinuada","Impossibilidade de reativação","Outros"],
} as const;

export type MovementOperation = keyof typeof movementReasons;
export function movementReasonSchema(operation: MovementOperation) {
  return z.object({
    reason: z.string().trim().min(1, "Selecione o motivo."),
    description: z.string().trim().max(2000).default(""),
  }).strict().superRefine((value, ctx) => {
    if (!(movementReasons[operation] as readonly string[]).includes(value.reason)) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Motivo inválido para esta operação." });
    }
    if (value.reason === "Outros" && value.description.length < 5) {
      ctx.addIssue({ code: "custom", path: ["description"], message: "Descreva o motivo da operação." });
    }
  });
}
