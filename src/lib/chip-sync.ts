import type { QueryClient } from "@tanstack/react-query";

/** Contratos de cache afetados por criação, importação, atualização e cancelamento de chips.
 * Usar prefixes evita depender de filtros/paginação e mantém dashboards e sininho coerentes.
 */
export const CHIP_SYNC_KEYS = [
  "auditoria",
  "customers",
  "quality",
  "customer-identity",
  "customer-details",
  "customer-options",
  "clientes-resumo",
  "assignment-search",
  "available-stock",
  "busca-global",
  "chip-owner",
  "imei-em-uso",
  "dashboard-geral",
  "dashboard-indicadores",
  "financial-lines",
  "chip-finance",
  "chip-imei-check",
  "dashboard",
  "alerts-feed",
  "tarefas",
  "tarefas-badge",
  "avisos-admin",
  "cancel-painel",
  "cancel-candidatos",
  "cancel-lotes",
  "linhas-em-cancelamento",
  "pedido-linhas",
  "conferences",
  "conference-history",
  "cancellation-attempts",
  "chips",
  "chip-history",
  "stock-board",
  "reseller-lines",
  "reseller-owned",
  "chips-binding",
  "reseller-review",
  "reseller-dashboard",
  "reseller-detail",
  "reseller-finance-summary",
  "resellers",
  "reativacao",
  "auditoria",
] as const;

export function atualizarIndicadoresDeChips(qc: Pick<QueryClient, "invalidateQueries">): void {
  for (const key of CHIP_SYNC_KEYS) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}
