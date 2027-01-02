import { customerSummary } from "./customer-summary";
import { planSchema } from "./service-plan";
import { profileSchema, profileKeys, type ProfileKey, validPhone } from "./customer-profile";
import { parseMoney } from "./money";
import { z } from "zod";
export function normalizeDocument(v: string) {
  return v.toUpperCase().replace(/[.\/\s-]/g, "");
}
export function validDocument(value: string): boolean {
  const d = normalizeDocument(value);
  if (!/^(?:[0-9]{11}|[A-Z0-9]{12}[0-9]{2})$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  for (let pass = 1; pass <= 2; pass++) {
    const weights =
      d.length === 11
        ? Array.from({ length: 8 + pass }, (_, i) => 9 + pass - i)
        : pass === 1
          ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
          : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const total = weights.reduce((sum, w, i) => sum + (d.charCodeAt(i) - 48) * w, 0);
    const digit =
      d.length === 11 ? ((total * 10) % 11) % 10 : total % 11 < 2 ? 0 : 11 - (total % 11);
    if (digit !== Number(d[d.length - 3 + pass])) return false;
  }
  return true;
}
export const customerSchema = z
  .object({
    ...profileSchema,
    cpf_responsavel: z
      .string()
      .trim()
      .transform(normalizeDocument)
      .refine((v) => !v || (/^\d{11}$/.test(v) && validDocument(v)), "CPF do responsável inválido")
      .optional(),
    id: z.string().uuid().optional(),
    revision: z.number().int().positive().optional(),
    name: z.string().trim().min(2, "Informe nome/razão social.").max(160),
    document: z
      .string()
      .max(24)
      .superRefine((v, ctx) => {
        if (!validDocument(v))
          ctx.addIssue({
            code: "custom",
            message: normalizeDocument(v).length > 11 ? "CNPJ inválido" : "CPF inválido",
          });
      })
      .transform(normalizeDocument),
    email: z
      .string()
      .trim()
      .email("E-mail inválido.")
      .max(254)
      .transform((v) => v.toLowerCase()),
    phone: z
      .string()
      .max(30)
      .transform((v) => v.replace(/\D/g, ""))
      .pipe(z.string().min(8, "Telefone obrigatório.").max(15)),
  })
  .strict()
  .refine((v) => !!v.id || validPhone(v.phone), {
    path: ["phone"],
    message: "Telefone ou DDD inválido",
  })
  .refine((v) => !v.id || !!v.revision, "Atualize o cliente antes de editar.");
export const customerFilter = z.object({
  board:z.literal("1").optional(),
  cycle:z.enum(["all","1","3","6","12","mixed","none"]).optional(),
  alerts:z.enum(["0","1"]).optional(),
  q: z.string().max(100).default(""),
  status: z.enum(["todos", "ativos", "inativos", "carteira", "conferencia", "modalidade"]).default("todos"),
  sort: z.enum(["nome", "nome_desc", "atualizado"]).default("nome"),
  page: z.number().int().min(0).max(100000).default(0),
});
export const assignmentSchema = z
  .object({
    plan: planSchema.optional(),
    installation: z
      .object({
        trackerModel: z.string().trim().max(120).optional(),
        technician: z.string().trim().max(120).optional(),
        date: z.string().date("Data de instalação inválida.").optional(),
      })
      .optional(),
    chip: z.string().uuid(),
    revision: z.number().int().positive(),
    expected: z.string().uuid().nullable(),
    customer: z.string().uuid().nullable(),
    model: z.string().trim().max(120).default(""),
    plate: z
      .string()
      .transform((v) => v.toUpperCase().replace(/[ -]/g, ""))
      .refine((v) => !v || /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(v), "Placa inválida."),
    /** IMEI informado no próprio vínculo; vazio mantém o que já existe. */
    imei: z
      .string()
      .trim()
      .max(32)
      .refine((v) => !v || /^\d{0,32}$/.test(v), "O IMEI é só de números.")
      .optional(),
    /**
     * Valor mensal da venda em reais (texto do jeito que a pessoa digita).
     * Obrigatório ao vincular a um cliente: sem ele o lucro não fecha no
     * painel. É a ÚNICA trava do sistema, a pedido do dono.
     */
    sale: z.string().trim().max(20).optional(),
    /** Se a linha já tem valor de venda gravado, o campo pode vir vazio. */
    currentSale: z.boolean().optional(),
    confirm: z.literal(true),
  })
  .strict()
  .superRefine((v, ctx) => {
    // Desvincular (sem cliente) nunca exige valor.
    if (!v.customer) return;
    const r = parseMoney(v.sale);
    if (r === "invalido" || r === 0 || (typeof r === "number" && r > 100000000)) {
      ctx.addIssue({
        code: "custom",
        path: ["sale"],
        message: "Valor de venda inválido. Use, por exemplo, 29,90.",
      });
      return;
    }
    // Vazio só passa quando a linha JÁ tem valor gravado (vem em `currentSale`).
    if (r === null && !v.currentSale) {
      ctx.addIssue({
        code: "custom",
        path: ["sale"],
        message:
          "Informe o valor mensal da venda desta linha. Sem ele o lucro não fecha no painel.",
      });
    }
  });
export const customerRow = z.object({
  ...(Object.fromEntries(profileKeys.map((k) => [k, z.string().nullish()])) as Record<
    ProfileKey,
    z.ZodOptional<z.ZodNullable<z.ZodString>>
  >),
  tipo_pessoa: z.string().nullish(),
  id: z.string(),
  name: z.string(),
  document: z.string(),
  email: z.string(),
  phone: z.string(),
  active: z.boolean(),
  revision: z.number(),
  chip_count: z.number(),
  vehicles:z.number().optional(),devices:z.number().optional(),flags:z.number().optional(),
  cycles:z.array(z.number()).optional(),dates:z.array(z.tuple([z.string(),z.number()])).optional(),
  cycle_total:z.number().nullish(),
  pending_modes: z.number().optional(),
  live_lines: z.number().optional(),
  has_service: z.boolean().optional(),
  stopped_at: z.string().nullish(),
  stop_reason: z.string().nullish(),
  stop_balance: z.string().nullish(),
  tracker_count: z.number().int().nonnegative().optional(),
  summary: customerSummary.optional(),
  tag_count: z.number().int().nonnegative().optional(),
});
export const customerList = z.object({
  rows: z.array(customerRow),
  total: z.number(),
  pageSize: z.number(),
});
export type Customer = z.infer<typeof customerRow>;
export const CUSTOMER_ACTIONS: Record<string, string> = {
  cliente_criado: "Cliente cadastrado",
  cliente_editado: "Cliente editado",
  cliente_inativado: "Cliente inativado",
  cliente_reativado: "Cliente reativado",
  lote_whmcs_02: "Importação assistida WHMCS • lote 02",
  lote_whmcs_03: "Importação assistida WHMCS • lote 03",
  piloto_whmcs: "Importação assistida WHMCS • piloto",
  plano_atualizado: "Plano e desconto atualizados",
  motivo_desativacao: "Motivo e situação financeira da desativação",
  chip_vinculado: "Chip vinculado",
  chip_desvinculado: "Chip desvinculado",
  chip_transferido: "Chip transferido",
  veiculo_editado: "Veículo do vínculo atualizado",
};

export const HOLDER_REASONS = [
  "venda do veículo",
  "troca de titularidade",
  "erro de cadastro",
  "outro",
] as const;
export const holderChangeSchema = z
  .object({
    chip: z.string().uuid(),
    revision: z.number().int().positive(),
    expected: z.string().uuid().nullable(),
    customer: z.string().uuid().nullable(),
    reason: z.enum(HOLDER_REASONS).optional(),
  })
  .strict()
  .refine((v) => v.expected !== v.customer, "Selecione um vínculo diferente.");
export function normalizeLineSearch(q: string): string {
  const s = q.trim();
  if (!/^[+\d() .-]+$/.test(s)) return s;
  const digits = s.replace(/\D/g, "");
  // Preserve complete IMEI and ICCID, including identifiers beginning with 55.
  return digits;
}
export function normalizeImeiSearch(q: string): string | null {
  const digits = normalizeLineSearch(q);
  return /^\d{15}$/.test(digits) ? digits : null;
}
export function lineSearchVariants(q: string): string[] {
  const digits = normalizeLineSearch(q);
  if (!digits) return [];
  const values = [digits];
  if (/^55\d{10,11}$/.test(digits)) values.push(digits.slice(2));
  else if (/^\d{10,11}$/.test(digits)) values.push("55" + digits);
  return values;
}

/** Vínculo interno independente da situação operacional. */
export function canChangeChipHolder(status: string): boolean {
  return [
    "ativo",
    "aguardando_ativacao",
    "em_cancelamento",
    "cancelado",
    "reativacao_solicitada",
    "inativo",
  ].includes(status);
}
export const HOLDER_BLOCKED_MESSAGE = "Situação desconhecida. Atualize a lista.";
