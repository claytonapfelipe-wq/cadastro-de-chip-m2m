import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lineNoticesFn } from "@/lib/api/line-notices.functions";
import { Button } from "@/components/ui/button";
import { decide } from "@/lib/decision";
import { toast } from "sonner";
const field = "block rounded-lg border bg-background p-2 w-full mt-1";
const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const stages: Record<string, string> = {
  request: "Pedido registrado",
  sent: "Em andamento",
  retry: "Reenviado",
  done: "Concluído",
  closed: "Encerrado",
};
export function LineNotices({
  clients,
  labels,
}: {
  clients: {
    id: string;
    name: string;
    kind: string;
    phone?: string | null | undefined;
    email?: string | null | undefined;
  }[];
  labels: Record<string, string>;
}) {
  const call = useServerFn(lineNoticesFn),
    cache = useQueryClient();
  const [iccid, setIccid] = useState(""),
    [recipient, pick] = useState(""),
    [kind, group] = useState<"cliente" | "revendedor">("cliente"),
    [charge, setCharge] = useState(""),
    [op, setOp] = useState<"cancelamento" | "reativação">("cancelamento");
  const list = useQuery({
    queryKey: ["line-notices"],
    queryFn: () => call({ data: { action: "list" } }),
    refetchInterval: 30000,
  });
  const find = useMutation({
    mutationFn: () => call({ data: { action: "find", iccid } }),
    onSuccess: ({ chip }) => {
      if (chip) {
        pick(chip.owner ?? "");
        group(chip.kind);
        setCharge("");
        setOp(chip.status === "cancelado" ? "reativação" : "cancelamento");
      }
    },
  });
  const save = useMutation({
    mutationFn: (data: Parameters<typeof call>[0]["data"]) => call({ data }),
    onSuccess: () => {
      toast.success("Registro atualizado. Confira a situação do aviso na lista.");
      find.reset();
      setIccid("");
      void cache.invalidateQueries({ queryKey: ["line-notices"] });
      void cache.invalidateQueries({ queryKey: ["cron-wa"] });
    },
  });
  const ch = find.data?.chip,
    person = clients.find((c) => c.id === recipient && c.kind === kind);
  const value = op === "reativação" ? list.data?.price : kind === "cliente" ? 2000 : 1500;
  const fee = charge === "zero" ? 0 : value;
  return (
    <fieldset
      disabled={save.isPending || find.isPending}
      className="rounded-2xl border bg-card p-5 space-y-4"
    >
      <h2 className="font-semibold text-lg">Avisos de cancelamento e reativação</h2>
      <p>
        Registre o pedido antes de desvincular a linha. Depois, faça a operação na aba
        correspondente. Este registro inicia os avisos e não envia comandos à operadora.
      </p>
      <div className="flex gap-2 items-end">
        <label>
          ICCID
          <input
            className={field}
            value={iccid}
            onChange={(e) => {
              setIccid(e.target.value);
              find.reset();
            }}
          />
        </label>
        <Button disabled={!iccid.trim()} onClick={() => find.mutate()}>
          Consultar linha
        </Button>
      </div>
      {ch && (
        <>
          <p>
            {ch.line} · {ch.status} · IMEI {ch.imei || "—"} · {ch.vehicle} · {ch.plate}
          </p>
          <div className="grid md:grid-cols-2 gap-3">
            <label>
              Pedido
              <select
                className={field}
                value={op}
                onChange={(e) => {
                  setOp(e.target.value === "reativação" ? "reativação" : "cancelamento");
                  setCharge("");
                }}
              >
                <option>cancelamento</option>
                <option>reativação</option>
              </select>
            </label>
            <label>
              Público
              <select
                className={field}
                disabled={!!ch.owner}
                value={kind}
                onChange={(e) => {
                  group(e.target.value === "cliente" ? "cliente" : "revendedor");
                  pick("");
                  setCharge("");
                }}
              >
                <option value="cliente">Cliente</option>
                <option value="revendedor">Revendedor</option>
              </select>
            </label>
            <label>
              Solicitante
              <select
                className={field}
                disabled={!!ch.owner}
                value={recipient}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Selecione o titular confirmado</option>
                {clients
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.email}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Taxa do solicitante
              <select className={field} value={charge} onChange={(e) => setCharge(e.target.value)}>
                <option value="">Escolha a cobrança</option>
                <option value="zero">Isentar · R$ 0,00</option>
                {value !== undefined && <option value="charge">Cobrar · {money(value)}</option>}
              </select>
            </label>
          </div>
          <p>O custo da operadora é registrado na conclusão, inclusive em caso de isenção.</p>
          {person && (
            <p>
              {person.phone || "Sem WhatsApp"} · {person.email || "Sem e-mail"}. Sem os dois
              contatos válidos, o aviso fica fora da fila.
            </p>
          )}
          <Button
            disabled={!person || !charge || fee === undefined}
            onClick={async () => {
              if (
                person &&
                fee !== undefined &&
                (await decide(
                  "Registrar pedido e iniciar avisos?",
                  person.name +
                    " · " +
                    op +
                    " · " +
                    iccid +
                    " · " +
                    money(fee) +
                    ". Confirme o titular e os dados do equipamento.",
                ))
              )
                save.mutate({
                  action: "register",
                  id: ch.id,
                  revision: ch.revision,
                  iccid,
                  recipient,
                  kind,
                  operation: op,
                  fee,
                });
            }}
          >
            Registrar pedido
          </Button>
        </>
      )}
      {(find.error || save.error || list.error) && (
        <p role="alert">{(find.error || save.error || list.error)?.message}</p>
      )}
      <h3 className="font-semibold">Acompanhamento · último aviso de cada pedido</h3>
      {list.data?.rows?.map((r) => (
        <div key={r.id} className="border-t py-2 space-y-1">
          <strong>
            {r.person} · {r.operation} · {stages[r.stage]}
          </strong>
          <p>
            {r.line} · ICCID {r.iccid} · Taxa {money(r.fee)}{" "}
            {r.cost !== null && " · Operadora " + money(r.cost)}
          </p>
          <p>{r.result && (labels[r.result] ?? r.result)}</p>
          {!r.closed && (r.stage === "request" || r.operation === "reativação") && (
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const close = r.stage === "request";
                if (
                  await decide(
                    close ? "Encerrar acompanhamento?" : "Confirmar reenvio já feito à operadora?",
                    close
                      ? "O aviso pendente será cancelado."
                      : "Esta ação registra o reenvio e gera um novo aviso ao solicitante.",
                  )
                )
                  save.mutate({
                    action: close ? "close" : "retry",
                    id: r.id,
                    attempts: r.attempts,
                  });
              }}
            >
              {r.stage === "request" ? "Encerrar pedido" : "Registrar reenvio de reativação"}
            </Button>
          )}
        </div>
      ))}
    </fieldset>
  );
}
