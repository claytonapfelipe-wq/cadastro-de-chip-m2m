import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { classifyLineFn } from "@/lib/api/dashboard-indicadores.functions";
import { destinations, financialTitles } from "@/lib/financial-lines";
import { Button } from "@/components/ui/button";

export function LineDestination({
  id,
  revision,
  current,
  refresh,
}: {
  id: string;
  revision: number;
  current: string | null;
  refresh: () => void;
}) {
  const save = useServerFn(classifyLineFn);
  const initial = destinations.find((k) => k === current) ?? "semRevisao";
  const [kind, setKind] = useState(initial);
  const mutation = useMutation({
    mutationFn: () => save({ data: { id, revision, kind } }),
    onSuccess: () => {
      toast.success("Classificação salva.");
      refresh();
    },
    onError: () => {
      toast.error("Não foi possível salvar. Confira a linha atualizada.");
      refresh();
    },
  });
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md bg-muted/50 p-2">
      <label className="grid gap-1 text-xs">
        Classificação operacional
        <select
          className="rounded-md border bg-background p-2 text-sm"
          disabled={mutation.isPending}
          value={kind}
          onChange={(e) => setKind(destinations[e.target.selectedIndex]!)}
        >
          {destinations.map((k) => (
            <option key={k} value={k}>
              {financialTitles[k]}
            </option>
          ))}
        </select>
      </label>
      {kind !== initial && (
        <Button
          type="button"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          Salvar classificação
        </Button>
      )}
      {kind === "avaliarCancelamento" && (
        <p className="w-full text-xs">
          A linha continua ativa e gera custo até o cancelamento efetivo.
        </p>
      )}
    </div>
  );
}
