import { z } from "zod";

export type AppRole = "administrador" | "colaborador";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9._-]{3,32}$/,
    "Usuário deve ter 3 a 32 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.",
  );
export const passwordSchema = z
  .string()
  .min(8, "A senha deve ter pelo menos 8 caracteres.")
  .max(72, "A senha deve ter no máximo 72 caracteres.");
export const roleSchema = z.enum(["administrador", "colaborador"]);

/** CPF do usuário: só dígitos. É conferido na hora de concluir um descarte. */
export const cpfSchema = z
  .string()
  .transform((v) => v.replace(/[^0-9]/g, ""))
  .refine((v) => v === "" || (v.length === 11 && !/^(\d)\1{10}$/.test(v)), "CPF inválido.");

export const createUserSchema = z.object({
  username: usernameSchema,
  full_name: z.string().trim().min(2, "Informe o nome completo.").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  role: roleSchema,
  password: passwordSchema,
  cpf: cpfSchema.optional(),
});
export const updateUserSchema = createUserSchema
  .omit({ password: true })
  .extend({ id: z.string().uuid(), password: passwordSchema.optional() });

export const setCpfSchema = z.object({ id: z.string().uuid(), cpf: cpfSchema });
export const setActiveSchema = z.object({ id: z.string().uuid(), active: z.boolean() });

/** Permissões por perfil. Futuras permissões operacionais entram aqui. */
export const teamFeatures = {
  catalog: "Editar catálogo de rastreadores",
  lines: "Cadastrar e editar chips do cliente",
  migration: "Acompanhar migração 2G para 4G",
  quality: "Controle de qualidade",
  send: "Enviar modelos individuais",
  history: "Histórico de envios",
  tasks: "Minhas conclusões",
} as const;
const operations = [
  "catalog",
  "lines",
  "migration",
  "quality",
  "send",
  "history",
  "tasks",
] as const;
export const PERMISSIONS = {
  administrador: [
    ...operations,
    "usuarios.gerenciar",
    "auditoria.ler",
    "fornecedores.editar",
    "chips.editar",
    "clientes.editar",
    "conferencias.editar",
    "feriados.gerenciar",
    "configuracoes.gerenciar",
  ],
  colaborador: [
    ...operations,
    "fornecedores.editar",
    "chips.editar",
    "clientes.editar",
    "conferencias.editar",
  ],
} as const satisfies Record<AppRole, readonly string[]>;
export type Permission = (typeof PERMISSIONS)["administrador"][number];
export function can(role: AppRole | null | undefined, perm: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[role] as readonly string[]).includes(perm);
}

/** Regras de alteração de status/papel; retorna mensagem de erro ou null. */
export function checkStatusChange(args: {
  actorId: string;
  targetId: string;
  targetIsActiveAdmin: boolean;
  activeAdminCount: number;
  nextActive: boolean;
  nextRole: AppRole;
}): string | null {
  const { actorId, targetId, targetIsActiveAdmin, activeAdminCount, nextActive, nextRole } = args;
  if (actorId === targetId && !nextActive) return "Você não pode desativar a sua própria conta.";
  if (actorId === targetId && nextRole !== "administrador")
    return "Você não pode remover o seu próprio perfil de administrador.";
  const losesAdmin = targetIsActiveAdmin && (!nextActive || nextRole !== "administrador");
  if (losesAdmin && activeAdminCount <= 1)
    return "Não é possível remover o último administrador ativo.";
  return null;
}

export const LOGIN_LIMITS = { windowMinutes: 15, perIdentifier: 5, perIp: 20 };
export function isRateLimited(failuresById: number, failuresByIp: number): boolean {
  return failuresById >= LOGIN_LIMITS.perIdentifier || failuresByIp >= LOGIN_LIMITS.perIp;
}
