import { z } from "zod";
export const details = {
  nome_fantasia: "Nome fantasia",
  rg_ie: "RG",
  data_nascimento_fundacao: "Data de nascimento",
  responsavel: "Nome completo do responsável",
  cpf_responsavel: "CPF do responsável",
  telefone_secundario: "Telefone secundário",
  email_financeiro: "E-mail financeiro",
  codigo_externo: "Código externo",
  observacoes: "Observações",
};
export const address = {
  cep: "CEP",
  logradouro: "Logradouro",
  numero: "Número",
  complemento: "Complemento",
  bairro: "Bairro",
  cidade: "Cidade",
  uf: "Estado (UF)",
  pais: "País",
  ponto_referencia: "Ponto de referência",
};
export const labels = { whatsapp: "WhatsApp", ...details, ...address };
export type ProfileKey = keyof typeof labels;
export const profileKeys = Object.keys(labels) as ProfileKey[];
export const digits = (s: string) => s.replace(/\D/g, "");
export function localPhone(s: string) {
  const n = digits(s);
  return /^55\d{10,11}$/.test(n) ? n.slice(2) : n;
}
export const validPhone = (s: string) =>
  /^(1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])\d{8,9}$/.test(
    localPhone(s),
  ) && /^[+() .\d-]+$/.test(s);
export function phoneMask(s: string) {
  const n = digits(s);
  if (!n) return "";
  if (s.startsWith("+") && n.length < 12) return "+" + n;
  const d = localPhone(n);
  if (d.length > 11) return n;
  const end = d.length === 11 ? 7 : 6;
  return (
    (n !== d ? "+55 " : "") +
    "(" +
    d.slice(0, 2) +
    (d.length > 2 ? ") " + d.slice(2, end) : "") +
    (d.length > end ? "-" + d.slice(end) : "")
  );
}
export function documentMask(s: string) {
  const d = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const groups = d.length > 11 || /[A-Z]/.test(d) ? [2, 3, 3, 4, 2] : [3, 3, 3, 2];
  let pos = 0;
  return groups
    .map((size, i) => {
      const part = d.slice(pos, i === groups.length - 1 ? undefined : pos + size);
      pos += size;
      return part ? (!i ? "" : i === groups.length - 1 ? "-" : i === 3 ? "/" : ".") + part : "";
    })
    .join("");
}
const optional = z.string().trim().max(254);
export const profileSchema = {
  ...(Object.fromEntries(profileKeys.map((k) => [k, optional.optional()])) as Record<
    ProfileKey,
    z.ZodOptional<typeof optional>
  >),
  observacoes: z.string().trim().max(4000).optional(),
  cep: z
    .string()
    .regex(/^(\d{5}-?\d{3})?$/, "CEP inválido")
    .transform(digits)
    .optional(),
  uf: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)?$/,
      "UF inválida",
    )
    .optional(),
  whatsapp: z
    .string()
    .refine((s) => !s || validPhone(s), "WhatsApp ou DDD inválido")
    .transform(digits)
    .optional(),
  telefone_secundario: z
    .string()
    .refine((s) => !s || validPhone(s), "Telefone secundário inválido")
    .transform(digits)
    .optional(),
  email_financeiro: z
    .union([z.literal(""), optional.email("E-mail financeiro inválido")])
    .optional(),
  data_nascimento_fundacao: z.union([z.literal(""), z.string().date()]).optional(),
};
