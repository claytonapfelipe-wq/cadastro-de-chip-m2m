import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { chipOwnerFn } from "@/lib/api/customers.functions";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { Button } from "@/components/ui/button";
import { ChipCustomerDetails } from "./CustomerDialogs";
import { ChipHistoryDialog } from "./ChipDialogs";

export function LineHistory({ line }: { line: { id: string; iccid: string } }) {
  const [open, setOpen] = useState(false);
  const [customer, setCustomer] = useState(false);
  const qc = useQueryClient();
  const get = useServerFn(chipOwnerFn);
  const owner = useQuery({
    queryKey: ["chip-owner", line.id],
    queryFn: () => get({ data: { id: line.id } }),
    enabled: open,
  });
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="Ver histórico e titular atual"
        className="text-primary underline underline-offset-2"
        onClick={() => setOpen(true)}
      >
        {line.iccid}
      </button>
      {open && (
        <ChipHistoryDialog
          chip={line}
          onClose={() => {
            setCustomer(false);
            setOpen(false);
          }}
        >
          {owner.error ? (
            <p role="alert">{owner.error.message}</p>
          ) : owner.isPending ? (
            <p>Consultando titular…</p>
          ) : owner.data?.client_id ? (
            <Button variant="outline" onClick={() => setCustomer(true)}>
              Abrir ficha do cliente atual
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              {owner.data?.reseller_id ? "Vinculado a revendedor" : "Sem titular atual"}
            </p>
          )}
          {customer && owner.data?.client_id && (
            <ChipCustomerDetails
              key={owner.data.client_id}
              id={owner.data.client_id}
              onClose={() => setCustomer(false)}
              onSaved={() => atualizarIndicadoresDeChips(qc)}
            />
          )}
        </ChipHistoryDialog>
      )}
    </span>
  );
}
