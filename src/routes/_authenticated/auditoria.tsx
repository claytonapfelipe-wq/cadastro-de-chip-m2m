import { ChangeDetails } from "@/components/app/ChangeDetails";
import { QualityReview } from "@/components/app/QualityReview";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { listAuditFn } from "@/lib/api/app.functions";
const auditTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
import { ACTION_LABELS } from "@/lib/chip-rules";
import { CUSTOMER_ACTIONS } from "@/lib/customer-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const Route = createFileRoute("/_authenticated/auditoria")({
  head: () => ({
    meta: [
      { title: "Auditoria | CarBlock Chips M2M" },
      { name: "description", content: "Histórico de ações administrativas do sistema." },
      { property: "og:title", content: "Auditoria | CarBlock Chips M2M" },
      { property: "og:description", content: "Histórico de ações administrativas do sistema." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditoriaPage,
});

const LABELS: Record<string, string> = {
  ...ACTION_LABELS,
  pedido_register: "Pedido de linha registrado",
  pedido_retry: "Pedido de linha reenviado",
  pedido_close: "Pedido de linha encerrado",
  linha_propria_descartada: "Linha do cliente descartada",
  migracao_atualizada: "Migração atualizada",
  preco_alterado: "Preço ajustado",
  conferencia_registrada: "Conferência registrada",
  tabela_preco_editada: "Tabela de preços editada",
  airtag_create: "AirTag cadastrada",
  airtag_edit: "AirTag editada",
  airtag_link: "AirTag vinculada",
  airtag_transfer: "AirTag transferida",
  airtag_inativa: "AirTag desvinculada e inativada",
  airtag_cancelada: "AirTag cancelada",
  airtag_descartada: "AirTag descartada",
  airtag_excluida: "AirTag excluída",
  registro_inserido: "Registro incluído",
  registro_alterado: "Registro alterado",
  registro_removido: "Registro removido",
  ...CUSTOMER_ACTIONS,
  usuario_criado: "Usuário criado",
  usuario_editado: "Usuário editado",
  usuario_desativado: "Usuário desativado",
  usuario_reativado: "Usuário reativado",
  login: "Login",
  login_administrador: "Login de administrador",
  auditoria_consultada: "Auditoria consultada",
  exportacao_preparada: "Exportação preparada",
  contestacao_aberta: "Contestação aberta",
  contestacao_atualizada: "Tratativa registrada",
  fornecedor_criado: "Fornecedor criado",
  fornecedor_editado: "Fornecedor editado",
  fornecedor_inativado: "Fornecedor inativado",
  fornecedor_reativado: "Fornecedor reativado",
  operadora_criada: "Operadora criada",
};
const ENTITY: Record<string, string> = {
  pedido_linha: "Pedido de linha",
  contestacao_fatura: "Contestação de fatura",
  fornecedor: "Fornecedor",
  modelo_rastreador: "Modelo de rastreador",
  linha_propria: "Linha do cliente",
  migracao_rastreador: "Migração",
  chip_price_changes: "Preço da linha",
  app_settings: "Configurações",
  invites: "Convite",
  signup_requests: "Solicitação de acesso",
  conference_history: "Conferência",
  national_holidays: "Feriado",
  disposal_reasons: "Motivo de descarte",
  cancellation_batches: "Lote de cancelamento",
  cancellation_attempts: "Tentativa de cancelamento",
  reactivation_tracking: "Reativação",
  stock_requests: "Pedido de estoque",
  reseller_fee_events: "Taxa do revendedor",
  chip_imports: "Importação de chips",
  reminder_preferences: "Preferências de lembrete",
  team_reminder_settings: "Lembretes da equipe",
  daily_tasks: "Tarefa da equipe",
  reseller_invoices: "Fatura do revendedor",
  reseller_service_orders: "Ordem de serviço",
  reseller_installment_plans: "Parcelamento",
  operadora: "Operadora",
  chip: "Chip",
  airtag: "AirTag",
  resellers: "Revendedor",
  reseller_vehicle_movements: "Movimentação de veículos",
  reseller_charges: "Serviços do revendedor",
  reseller_vehicle_counts: "Contagem de veículos",
  reseller_manual_charges: "Cobrança avulsa",
  reseller_installments: "Parcelas",
  cliente: "Cliente",
};
function entityName(d: unknown): string | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (o["msisdn"]) return [o["msisdn"], o["vehicle_plate"], o["iccid"]].filter(Boolean).join(" · ");
  if (o["serial"]) return [o["name"], o["serial"]].filter(Boolean).join(" · ");
  const v =
    o["section"] ?? o["model"] ?? o["company_name"] ?? o["name"] ?? o["iccid"] ?? o["reference"];
  return typeof v === "string" ? v : null;
}

function AuditoriaPage() {
  const [actor, setActor] = useState("");
  const { me } = Route.useRouteContext();
  const fetchAudit = useServerFn(listAuditFn);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["auditoria", page, actor],
    refetchOnMount: "always",
    queryFn: () => fetchAudit({ data: { page, actor } }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Histórico de alterações</h1>
        {me.role === "administrador" && <QualityReview />}
        <p className="text-sm text-muted-foreground">
          Horário de Brasília · {q.data?.total ?? "…"} registros
        </p>
      </div>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="text-sm font-medium min-w-0">
          Responsável pela alteração
          <select
            className="mt-1 block w-full max-w-full rounded-lg border bg-background p-2 sm:w-96"
            value={actor}
            onChange={(e) => {
              setPage(0);
              setActor(e.target.value);
            }}
          >
            <option value="">Todos os colaboradores e sistema</option>
            <option value="unassigned">Sistema ou sem autor registrado</option>
            {q.data?.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.active === null ? " · histórico" : p.active ? "" : " · inativo"}
              </option>
            ))}
          </select>
        </label>
        <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
          Atualizar
        </Button>
      </div>
      {q.isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      {q.error && (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-2">
        {q.data?.entries.map((e) => (
          <Card key={e.id}>
            <CardContent className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold">{LABELS[e.action] ?? e.action}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {auditTime.format(new Date(e.created_at))}
                </span>
              </div>
              <div className="text-sm text-muted-foreground">
                Por:{" "}
                {e.actor_id
                  ? (e.actor_label ?? q.data.names[e.actor_id] ?? e.actor_id)
                  : "Sistema ou sem autor registrado"}
                {e.target_user_id && (
                  <> · Alvo: {q.data.names[e.target_user_id] ?? e.target_user_id}</>
                )}
                {e.entity_type && (
                  <>
                    {" "}
                    · {ENTITY[e.entity_type] ?? e.entity_type}:{" "}
                    {entityName(e.after_data) ?? entityName(e.before_data) ?? e.entity_id ?? "—"}
                  </>
                )}
              </div>
              <ChangeDetails before={e.before_data} after={e.after_data} />
              {(e.before_data || e.after_data) && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer text-primary">Ver antes/depois</summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <pre className="overflow-auto rounded bg-muted p-2">
                      {JSON.stringify(e.before_data, null, 2) ?? "—"}
                    </pre>
                    <pre className="overflow-auto rounded bg-muted p-2">
                      {JSON.stringify(e.after_data, null, 2) ?? "—"}
                    </pre>
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        ))}
        {q.data && q.data.entries.length === 0 && (
          <p className="text-muted-foreground">Nenhum registro.</p>
        )}
      </div>
      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          size="sm"
          disabled={page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          Anterior
        </Button>
        <span className="text-sm text-muted-foreground">
          Página {page + 1} de {pages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page + 1 >= pages}
          onClick={() => setPage((p) => p + 1)}
        >
          Próxima
        </Button>
      </div>
    </div>
  );
}
