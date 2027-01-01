export type Scope =
  | "team"
  | "fleet"
  | "always"
  | "assignment"
  | "chip"
  | "tag"
  | "action"
  | "partner"
  | "carrier"
  | "conference";
export function needsPin(scope: Scope, input: unknown) {
  const d = (input ?? {}) as {
    expected?: string | null;
    customer?: string | null;
    holder?: { expected?: string | null; customer?: string | null };
    action?: string;
    op?: string;
    vinculo?: boolean;
  };
  switch (scope) {
    case "team":
      return !["admin", "access", "models", "history", "search", "preview"].includes(d.op ?? "");
    case "fleet":
      return !["catalog", "list", "progress", "targets"].includes(d.op ?? "");
    case "assignment":
      return d.expected !== null && d.expected !== d.customer;
    case "chip":
      return !!d.holder && d.holder.expected !== null && d.holder.expected !== d.holder.customer;
    case "tag":
      return !["create", "link", "edit"].includes(d.op ?? "");
    case "action":
      return ![
        "chip_ativado",
        "chip_reativado",
        "chip_reativacao_solicitada",
        "chip_inativado",
      ].includes(d.action ?? "");
    case "conference":
      return (input as { result: string }).result !== "reativar";
    case "partner":
      return d.vinculo !== true;
    default:
      return true;
  }
}
export function needsCarrier(scope: Scope, input: unknown) {
  return (
    (scope === "conference" && (input as { result: string }).result === "nao_cancelado") ||
    scope === "carrier" ||
    (scope === "action" &&
      ["chip_cancelamento_enviado", "chip_nao_cancelado"].includes(
        (input as { action: string }).action,
      ))
  );
}
