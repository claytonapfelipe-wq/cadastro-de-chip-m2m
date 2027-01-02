import { z } from "zod";
import { HOLDER_REASONS } from "./customer-rules";
import { addDays, differenceInCalendarDays, format, isValid, parseISO } from "date-fns";

export const CHIP_STATUS = [
  "aguardando_ativacao",
  "ativo",
  "em_cancelamento",
  "cancelado",
  "reativacao_solicitada",
  "inativo",
  "descartado",
] as const;
export type ChipStatus = (typeof CHIP_STATUS)[number];
export const CHIP_LABELS: Record<ChipStatus, string> = {
  aguardando_ativacao: "Aguardando ativação",
  ativo: "Ativos",
  em_cancelamento: "Em cancelamento",
  cancelado: "Cancelados",
  reativacao_solicitada: "Reativação solicitada",
  inativo: "Inativos",
  descartado: "Descartados",
};
export const CHIP_ACTIONS = [
  "chip_ativado",
  "chip_cancelamento_enviado",
  "chip_cancelado",
  "chip_nao_cancelado",
  "chip_reativacao_solicitada",
  "chip_reativado",
  "chip_inativado",
  "chip_descartado",
] as const;
export type ChipAction = (typeof CHIP_ACTIONS)[number];
export const ACTION_LABELS: Record<string, string> = {
  chip_criado: "Chip cadastrado",
  chip_editado: "Cadastro editado",
  chip_ativado: "Ativação confirmada",
  chip_cancelamento_enviado: "Enviado para cancelamento",
  chip_cancelado: "Cancelamento confirmado",
  chip_nao_cancelado: "Registrar reenvio de cancelamento",
  chip_reativacao_solicitada: "Solicitar reativação",
  chip_reativado: "Reativação confirmada",
  chip_inativado: "Inativar linha",
  chip_descartado: "Dar baixa (descarte)",
  chip_conferencia_reativado: "Reativação confirmada na conferência",
};
export const ACTIVATION_DAYS = 90;
export const ALERT_DAYS = 7;

/**
 * Limpa um identificador (ICCID, linha, IMEI) vindo de planilha ou digitação.
 *
 * Alguns paineis de fornecedor — os da plataforma Arya, por exemplo — exportam
 * o número embrulhado no truque do Excel para não arredondar dígitos. O
 * embrulho protege o dado, mas não faz parte dele: sem remover, o ICCID não
 * passaria na validação de "só dígitos" e a linha seria recusada.
 */
export function normalizeIccid(value: string): string {
  return value
    .trim()
    .replace(/^="?/, "")
    .replace(/"$/, "")
    .replace(/^[\s']+/, "")
    .replace(/\s/g, "");
}
export function todayBR(): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}
export function formatLocalDate(date: string | null): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}
export function activationDeadline(purchase: string): string {
  const parsed = parseISO(purchase);
  return isValid(parsed) ? format(addDays(parsed, ACTIVATION_DAYS), "yyyy-MM-dd") : "";
}
export function graceState(
  purchase: string,
  today: string,
  alertDays = ALERT_DAYS,
): "vencida" | "proxima" | "no_prazo" {
  return deadlineState(activationDeadline(purchase), today, alertDays);
}
export function deadlineState(deadline: string, today: string, alertDays = ALERT_DAYS) {
  const days = differenceInCalendarDays(parseISO(deadline), parseISO(today));
  return days < 0 ? "vencida" : days <= alertDays ? "proxima" : "no_prazo";
}
export function allowedActions(status: ChipStatus): ChipAction[] {
  switch (status) {
    case "aguardando_ativacao":
      return ["chip_ativado", "chip_cancelamento_enviado", "chip_inativado"];
    case "ativo":
      return ["chip_cancelamento_enviado", "chip_inativado"];
    case "em_cancelamento":
      return ["chip_cancelado", "chip_nao_cancelado"];
    case "cancelado":
      return ["chip_reativacao_solicitada", "chip_inativado"];
    case "reativacao_solicitada":
      return ["chip_reativado"];
    // Inativo não é terminal: pode ser ativado, enviado para cancelamento,
    // corrigido para cancelado, vinculado ou descartado. Quem já teve
    // cancelamento efetivado deve seguir o fluxo de pedido de reativação.
    case "inativo":
      return ["chip_ativado", "chip_reativacao_solicitada", "chip_cancelamento_enviado", "chip_descartado"];
    // Descartado e o fim da vida do chip: nenhuma acao.
    case "descartado":
      return [];
  }
}
/** Confere histórico de cancelamento antes de liberar opções de inativo.
 * Mesmo que o cache esteja antigo, o banco valida revisão e situação novamente. */
export function canExecuteChipAction(
  chip: Pick<ChipRow, "status" | "cancellation_effective_at">,
  action: ChipAction,
): boolean {
  if (!allowedActions(chip.status).includes(action)) return false;
  if (chip.status === "inativo") {
    const foiCancelado = chip.cancellation_effective_at !== null;
    if (action === "chip_ativado" || action === "chip_cancelamento_enviado") return !foiCancelado;
    if (action === "chip_reativacao_solicitada") return foiCancelado;
  }
  return true;
}

const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.")
  .refine((v) => isValid(parseISO(v)) && format(parseISO(v), "yyyy-MM-dd") === v, "Data inválida.");
export const chipFormSchema = z
  .object({
    id: z.string().uuid().optional(),
    revision: z.number().int().positive().optional(),
    msisdn: z.string().trim().max(32).default(""),
    iccid: z
      .string()
      .transform(normalizeIccid)
      .pipe(z.string().regex(/^\d{1,32}$/, "ICCID obrigatório: use até 32 dígitos como texto.")),
    imei: z.string().trim().max(32).default(""),
    carrier_id: z.string().uuid("Selecione a operadora."),
    supplier_id: z.string().uuid("Selecione o fornecedor."),
    // Data de compra opcional (decisão do dono, 07/12/2026): há chips antigos
    // cuja data ninguém sabe. Vazio = desconhecida, a confirmar depois. Só a
    // data futura é recusada.
    purchase_date: localDate
      .refine((v) => v <= todayBR(), "A compra não pode estar no futuro.")
      .nullable()
      .optional(),
    activation_deadline_override: localDate.nullable().optional(),
    activation_date: localDate.refine(v=>v<=todayBR(),"A ativação efetiva não pode estar no futuro.").nullable().optional(),
    vehicle_model: z.string().trim().max(120).optional(),
    vehicle_plate: z.string().transform(v=>v.toUpperCase().replace(/[ -]/g,"")).refine(v=>!v||/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(v),"Placa inválida.").optional(),
    notes: z.string().trim().max(2000).default(""),
    // Valor de compra e de venda por linha, para o sistema apurar custo e lucro.
    cost_cents: z.number().int().min(0).max(100000000).nullable().optional(),
    sale_cents: z.number().int().min(0).max(100000000).nullable().optional(),
  })
  .strict()
  .refine((v) => !v.id || !!v.revision, "Atualize o registro antes de editar.");
export const chipSaveSchema = z
  .object({ form: chipFormSchema, holder: z.object({expected:z.string().uuid().nullable(),customer:z.string().uuid().nullable(),reason:z.enum(HOLDER_REASONS).optional()}).optional(), duplicateIds: z.array(z.string().uuid()).max(1000).default([]), imeiConfirmed: z.boolean().default(false) })
  .strict()
  .refine(({ holder, form }) => !holder?.customer || (form.sale_cents ?? 0) > 0, {
    path: ["form", "sale_cents"],
    message: "Informe uma mensalidade maior que zero para vincular o chip.",
  });
export const chipActionSchema = z
  .object({
    id: z.string().uuid(),
    revision: z.number().int().positive(),
    action: z.enum(CHIP_ACTIONS),
    activation_date: localDate.optional(),
  })
  .strict()
  .refine(
    (v) => !["chip_ativado", "chip_reativado"].includes(v.action) || !!v.activation_date,
    "Informe a data de ativação.",
  );
export const chipFilterSchema = z.object({
  q: z.string().max(100).default(""),
  status: z.enum(["todos", ...CHIP_STATUS]).default("todos"),
  carrier: z.string().default(""),
  supplier: z.string().default(""),
  grace: z.enum(["todos", "no_prazo", "proxima", "vencida"]).default("todos"),
  /** Só os chips sem IMEI: é o que falta para completar o cadastro. */
  sem_imei: z.enum(["", "true"]).default(""),
  /** Só linhas em uso (cliente ou revendedor) sem valor de venda. */
  sem_venda: z.enum(["", "true"]).default(""),
  sort: z.enum(["atualizado", "linha", "iccid", "limite", "compra"]).default("atualizado"),
  page: z.number().int().min(0).max(100000).default(0),
});
export type ChipFilter = z.infer<typeof chipFilterSchema>;
export const chipRowSchema = z.object({
  id: z.string(),
  msisdn: z.string().nullable(),
  iccid: z.string(),
  imei: z.string().nullable(),
  carrier_id: z.string(),
  supplier_id: z.string(),
  carrier_name: z.string(),
  supplier_name: z.string(),
  purchase_date: z.string().nullable(),
  activation_date: z.string().nullable(),
  activation_deadline: z.string().nullable(),
  activation_deadline_override: z.string().nullable().optional(),
  reactivation_requested_at: z.string().nullable().optional(),
  reactivation_date: z.string().nullable().optional(),
  cancellation_sent_at: z.string().nullable(),
  cancellation_effective_at: z.string().nullable(),
  status: z.enum(CHIP_STATUS),
  notes: z.string().nullable(),
  revision: z.number(),
  client_id: z.string().nullable().optional(),
  reseller_id: z.string().nullable().optional(),
  vehicle_model: z.string().nullable().optional(),
  tracker_model: z.string().nullish(),
  cost_cents: z.number().int().nullable(),
  sale_cents: z.number().int().nullable(),
  plan_months: z.number().nullish(),
  plan_cents: z.number().nullish(),
  plan_due: z.string().nullish(),
  vehicle_plate: z.string().nullable().optional(),
});
export type ChipRow = z.infer<typeof chipRowSchema>;
export const chipListSchema = z.object({
  rows: z.array(chipRowSchema.extend({tracker_mode:z.string().nullish()})),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  today: z.string(),
  alertDays: z.number(),
  counts: z.object({
    total: z.number(),
    aguardando_ativacao: z.number(),
    ativo: z.number(),
    em_cancelamento: z.number(),
    cancelado: z.number(),
    reativacao_solicitada: z.number().default(0),
    inativo: z.number().default(0),
    descartado: z.number().default(0),
  }),
});
