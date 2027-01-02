import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { linkedLinesFn } from "@/lib/api/customers.functions";
import { priceReview } from "@/lib/customer-summary";
import { AssignmentDialog, type AssignmentChip, type CustomerIdentity } from "./CustomerLines";

export function LineAlerts({
  customer,
  chipId,
  view,
  refresh,
}: {
  customer: CustomerIdentity;
  chipId?: string;
  view?: (id: string, page: number) => void;
  refresh: () => void;
}) {
  const get = useServerFn(linkedLinesFn);
  const [edit, setEdit] = useState<{ line: AssignmentChip; field: "mode" | "sale" }>();
  const q = useQuery({
    queryKey: ["customer-details", customer.id, "alerts", chipId ?? "all"],
    queryFn: async () => {
      const rows: (AssignmentChip & { page: number })[] = [];
      for (let page = 0; ; page++) {
        const result = await get({
          data: { id: customer.id, page, ...(chipId ? { chipId } : {}) },
        });
        rows.push(
          ...result.rows
            .filter((r) => r.status === "ativo" && !r.reseller_id)
            .map((r) => ({ ...r, page })),
        );
        if (!result.rows.length || (page + 1) * 25 >= result.total) return rows;
      }
    },
  });
  if (q.isError)
    return (
      <button onClick={() => q.refetch()}>
        Falha ao consultar linhas. Clique para tentar novamente.
      </button>
    );
  if (!q.data) return <p>Consultando linhas…</p>;
  return (
    <div className="space-y-2 text-sm">
      {q.data.map((line) => {
        const price = priceReview(line.plan_cents ?? line.sale_cents, line.plan_months ?? 1);
        if (!price && line.tracker_mode && customer.active) return null;
        return (
          <div key={line.id} className="border-t border-amber-300 pt-2">
            <strong>
              {line.vehicle_plate || line.vehicle_model || "Sem placa"} · Linha{" "}
              {line.msisdn || line.iccid}
            </strong>
            {!customer.active ? (
              <button className="block underline" onClick={() => view?.(line.id, line.page)}>
                Linha ativa em cadastro inativo. Clique aqui para revisar a transferência ou
                desvinculação.
              </button>
            ) : (
              <>
                {!line.tracker_mode && (
                  <button
                    className="block text-left font-semibold underline py-1"
                    onClick={() => setEdit({ line, field: "mode" })}
                  >
                    Clique aqui para informar se o rastreador é do cliente (compra) ou da CarBlock
                    (locação)
                  </button>
                )}
                {price && (
                  <button
                    className="block text-left font-semibold underline py-1"
                    onClick={() => setEdit({ line, field: "sale" })}
                  >
                    {price} · Clique aqui para editar o valor do plano
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
      {edit && (
        <AssignmentDialog
          chip={edit.line}
          target={customer}
          transfer={false}
          focusField={edit.field}
          onClose={() => setEdit(undefined)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
