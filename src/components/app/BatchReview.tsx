import { plural } from "@/lib/utils";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { classifyBatchFn } from "@/lib/api/dashboard-indicadores.functions";
import { destinations, financialTitles } from "@/lib/financial-lines";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
type Row = {
  id: string;
  revision: number;
  msisdn: string | null;
  iccid: string;
  destination: string | null;
  cost_cents: number | null;
};
export function BatchReview({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [kind, setKind] = useState("");
  const [confirm, setConfirm] = useState(false);
  const save = useServerFn(classifyBatchFn);
  const target = destinations.find((k) => k === kind);
  const selected = rows.filter((r) => ids.includes(r.id));
  const changes = selected.filter((r) => (r.destination ?? "semRevisao") !== kind);
  const mutation = useMutation({
    mutationFn: async () => {
      if (!target || !changes.length) throw Error();
      return save({
        data: { kind: target, rows: changes.map(({ id, revision }) => ({ id, revision })) },
      });
    },
    onSuccess: (n) => {
      toast.success("Classificação salva em " + plural(n, "linha") + ".");
      setIds([]);
      setConfirm(false);
      refresh();
    },
    onError: () => {
      toast.error(
        "Falha ao confirmar o lote. Confira os dados atualizados antes de tentar novamente.",
      );
      setConfirm(false);
      refresh();
    },
  });
  if (!rows.length) return null;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        Classificar em lote · {plural(rows.length, "linha livre", "linhas livres")} nesta página
      </summary>
      <fieldset disabled={mutation.isPending} className="mt-2 space-y-3">
        {!confirm && (
          <>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={ids.length === rows.length}
                onChange={(e) => setIds(e.target.checked ? rows.map((r) => r.id) : [])}
              />
              Selecionar todas desta página
            </label>
            <div className="max-h-52 overflow-auto">
              {rows.map((r) => (
                <label key={r.id} className="flex gap-2 border-b py-2">
                  <input
                    type="checkbox"
                    checked={ids.includes(r.id)}
                    onChange={(e) =>
                      setIds(e.target.checked ? [...ids, r.id] : ids.filter((id) => id !== r.id))
                    }
                  />
                  <span className="break-all">
                    {r.msisdn} · {r.iccid} ·{" "}
                    {financialTitles[destinations.find((k) => k === r.destination) ?? "semRevisao"]}
                  </span>
                </label>
              ))}
            </div>
            <select
              aria-label="Destino do lote"
              className="rounded border bg-background p-2"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">Escolher classificação</option>
              {destinations.map((k) => (
                <option key={k} value={k}>
                  {financialTitles[k]}
                </option>
              ))}
            </select>
            <p>
              {plural(ids.length, "selecionada")} ·{" "}
              {plural(target ? changes.length : 0, "alteração", "alterações")}. Trocar de página ou
              busca limpa a seleção.
            </p>
            <Button
              size="sm"
              disabled={!target || !changes.length}
              onClick={() => setConfirm(true)}
            >
              Revisar lote
            </Button>
          </>
        )}
        {confirm && target && (
          <>
            <strong>
              {financialTitles[target]} · {plural(changes.length, "alteração", "alterações")}
            </strong>
            <ul className="max-h-40 overflow-auto">
              {changes.map((r) => (
                <li key={r.id}>
                  {r.msisdn} · {r.iccid}
                </li>
              ))}
            </ul>
            <p>
              Custo mensal conhecido de{" "}
              {formatMoney(changes.reduce((s, r) => s + (r.cost_cents ?? 0), 0))}. A classificação
              mantém as linhas ativas e os custos atuais.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setConfirm(false)}>
                Voltar
              </Button>
              <Button size="sm" onClick={() => mutation.mutate()}>
                Confirmar lote
              </Button>
            </div>
          </>
        )}
      </fieldset>
    </details>
  );
}
