import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { storageFn } from "@/lib/api/messages.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const key = ["message-storage"];
const mb = (bytes: number) =>
  (bytes / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " MiB";
const rules = [
  ["Testes · consulta no painel", 5],
  ["Campanhas comemorativas", 10],
  ["Alertas internos", 60],
  ["Falhas confirmadas", 60],
  ["Relatórios de revendedores", 180],
  ["Comunicados financeiros", 365],
];
const policies = ["festa", "relatorio", "financeiro", "preservar"] as const;
export function MessageStorage({ compact, onOpen }: { compact?: boolean; onOpen?: () => void }) {
  const call = useServerFn(storageFn);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: () => call({ data: {} }),
    refetchInterval: 60000,
  });
  const save = useMutation({
    mutationFn: (data: Parameters<typeof call>[0]["data"]) => call({ data }),
    onSuccess: (d) => {
      cache.setQueryData(key, d);
      toast.success("Configuração salva");
    },
    onError: () => toast.error("Falha ao salvar configuração"),
  });
  const d = query.data;
  if (!d)
    return <p>{query.isError ? "Armazenamento indisponível" : "Consultando armazenamento…"}</p>;
  const percent = d.mb ? (100 * d.db) / (1048576 * d.mb) : null;
  return (
    <section className="rounded-xl border bg-card p-4 space-y-4 text-sm">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h3 className="font-semibold text-base">Armazenamento e limpeza</h3>
        {compact && (
          <Button size="sm" variant="outline" onClick={onOpen}>
            Ver detalhes
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {Object.entries({
          "Banco de dados": mb(d.db),
          Mensageria: mb(d.used),
          "Registros com prazo vencido": d.eligible,
        }).map(([k, v]) => (
          <div key={k} className="bg-muted p-3 rounded-lg">
            {k}
            <strong className="block text-lg">{v}</strong>
          </div>
        ))}
      </div>
      {percent === null ? (
        <p>Capacidade do plano ainda não informada.</p>
      ) : (
        <div>
          <progress value={percent} max={100} className="w-full" />
          <p>
            {percent.toFixed(1)}% de {d.mb} MiB do banco{" "}
            {percent >= 80 && "· Atenção, revise o consumo e a capacidade do plano."}
          </p>
        </div>
      )}
      <p>
        Verificação diária às 8h de Brasília · {d.counts.pending} mensagens em aberto ou agendadas ·{" "}
        {d.counts.cancel} cancelamentos · {d.counts.resume} reativações
      </p>
      {!compact && (
        <>
          <form
            className="flex flex-wrap gap-2 items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const v = new FormData(e.currentTarget).get("mb");
              save.mutate({ mb: v ? Number(v) : null });
            }}
          >
            <label>
              Capacidade do banco em MiB (opcional)
              <input
                name="mb"
                type="number"
                min="1"
                defaultValue={d.mb ?? ""}
                className="block bg-background border rounded-lg p-2"
              />
            </label>
            <Button disabled={save.isPending}>Salvar capacidade</Button>
          </form>
          <p>
            O consumo inclui índices e espaço reservado para reutilização. A limpeza pode liberar
            espaço interno sem reduzir imediatamente o tamanho do banco.
          </p>
          <h4 className="font-semibold">Prazos de retenção</h4>
          <div className="divide-y">
            {rules.map(([k, v]) => (
              <div key={k} className="flex justify-between py-2 gap-3">
                <span>{k}</span>
                <strong>{v} dias</strong>
              </div>
            ))}
          </div>
          <p>
            Após o prazo, o sistema remove o texto, o assunto e os contatos da fila. Preserva o
            resultado, a auditoria e os vínculos. Os testes avulsos têm apenas resumo de auditoria.
            O prazo limita a consulta desses testes.
          </p>
          <p>
            Mensagens pendentes, resultados incertos e documentos de cancelamento e reativação ficam
            protegidos. Os administradores recebem avisos diários no painel.
          </p>
          <h4 className="font-semibold">Classificação para novos envios</h4>
          <p>
            O modo automático reconhece campanhas comemorativas pelo nome do modelo. Se necessário,
            escolha a categoria antes de programar. Envios sem categoria reconhecida ficam
            preservados. Falhas seguem o prazo de 60 dias, salvo documentos protegidos ou
            preservação explícita.
          </p>
          {d.models.map((m) => (
            <label key={m.id} className="flex flex-wrap gap-2 justify-between items-center">
              {m.name}
              <select
                className="bg-background border p-2 rounded-lg"
                disabled={save.isPending}
                value={m.policy ?? ""}
                onChange={(e) =>
                  save.mutate({
                    model: m.id,
                    policy: policies.find((v) => v === e.target.value) ?? null,
                  })
                }
              >
                <option value="">Automático</option>
                <option value="festa">Comemorativa · 10 dias</option>
                <option value="relatorio">Relatório · 180 dias</option>
                <option value="financeiro">Financeiro · 365 dias</option>
                <option value="preservar">Preservar</option>
              </select>
            </label>
          ))}
          <h4 className="font-semibold">Últimas verificações</h4>
          {!d.runs.length && <p>Aguardando a primeira verificação.</p>}
          {d.runs.map((r) => (
            <p key={r.ran}>
              {new Date(r.ran).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} ·{" "}
              {r.cleaned} registros resumidos · {mb(r.bytes)} de conteúdo removido
            </p>
          ))}
        </>
      )}
    </section>
  );
}
