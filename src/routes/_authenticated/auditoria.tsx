import {ChangeDetails} from "@/components/app/ChangeDetails";
import { QualityReview } from "@/components/app/QualityReview";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { listAuditFn } from "@/lib/api/app.functions";
import { formatDateTimeBR } from "@/lib/datetime";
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
  airtag_create:"AirTag cadastrada", airtag_edit:"AirTag editada", airtag_link:"AirTag vinculada", airtag_transfer:"AirTag transferida",airtag_inativa:"AirTag desvinculada e inativada",airtag_cancelada:"AirTag cancelada",airtag_descartada:"AirTag descartada",airtag_excluida:"AirTag excluída",
  registro_inserido:"Registro incluído",registro_alterado:"Registro alterado", registro_removido:"Registro removido",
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
  contestacao_fatura: "Contestação de fatura",
  fornecedor: "Fornecedor",
  operadora: "Operadora",
  chip: "Chip", airtag:"AirTag",resellers:"Revendedor",reseller_invoices:"Fatura",reseller_vehicle_movements:"Movimentação de veículos",reseller_charges:"Serviços do revendedor",reseller_vehicle_counts:"Contagem de veículos",reseller_manual_charges:"Cobrança avulsa",reseller_installments:"Parcelas",
  cliente: "Cliente",
};
function entityName(d: unknown): string | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if(o["msisdn"])return [o["msisdn"],o["vehicle_plate"],o["iccid"]].filter(Boolean).join(" · ");
  if(o["serial"])return [o["name"],o["serial"]].filter(Boolean).join(" · ");
  const v = o["company_name"] ?? o["name"] ?? o["iccid"] ?? o["reference"];
  return typeof v === "string" ? v : null;
}

function AuditoriaPage() {
  const { me } = Route.useRouteContext();
  const fetchAudit = useServerFn(listAuditFn);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["auditoria", page],
    refetchOnMount:"always",
    queryFn: () => fetchAudit({ data: { page } }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Histórico de alterações</h1>
        {me.role === "administrador" && <QualityReview />}
        <p className="text-sm text-muted-foreground">
          Registros permanentes de toda a equipe. Horário de Brasília.
        </p>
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
                  {formatDateTimeBR(e.created_at)}
                </span>
              </div>
              <div className="text-sm text-muted-foreground">
                Por: {e.actor_id ? (e.actor_label ?? q.data.names[e.actor_id] ?? e.actor_id) : "Sistema"}
                {e.target_user_id && (
                  <> · Alvo: {q.data.names[e.target_user_id] ?? e.target_user_id}</>
                )}
                {e.entity_type && (
                  <>
                    {" "}
                    · {ENTITY[e.entity_type] ?? e.entity_type}:{" "}
                    {entityName(e.after_data) ?? entityName(e.before_data) ?? e.entity_id}
                  </>
                )}
              </div>
              <ChangeDetails before={e.before_data} after={e.after_data}/>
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
