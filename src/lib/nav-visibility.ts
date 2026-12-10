import { can, type AppRole, type Permission } from "./user-rules";

/**
 * Quem vê cada item no menu lateral.
 *
 * A única mudança aqui é de organização: as telas do dia a dia que moraram
 * para dentro de Configurações continuam existindo, com o mesmo endereço —
 * só que quem entra em Configurações as encontra como cartões lá dentro, em
 * vez de um botão para cada coisa na lateral.
 *
 * O colaborador não abre Configurações, então para ele essas telas continuam
 * no menu. Sem isso ele perderia o próprio trabalho (tarefas e agenda).
 */
export function mostrarNoMenu(
  item: { perm?: Permission; dentroDeConfiguracoes?: boolean },
  role: AppRole | null | undefined,
): boolean {
  if (item.perm && !can(role, item.perm)) return false;
  if (item.dentroDeConfiguracoes && can(role, "configuracoes.gerenciar")) return false;
  return true;
}

/** Marca o botão "Configurações" quando a tela aberta mora dentro dele. */
export function configuracaoEmFoco(path: string, telasDentro: readonly string[]): boolean {
  if (path.startsWith("/configuracoes")) return true;
  return telasDentro.some((t) => path === t || path.startsWith(`${t}/`));
}
