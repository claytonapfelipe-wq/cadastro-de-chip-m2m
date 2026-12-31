import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { messagesFn } from "@/lib/api/messages.functions";
import { decide } from "@/lib/decision";
import { Button } from "@/components/ui/button";
const labels: Record<string, string> = {
  pending: "Agendadas",
  sending: "Em processamento",
  sent: "Enviadas",
  queued: "Na fila do provedor",
  failed: "Com erro",
  unknown: "A conferir",
  cancelled: "Canceladas",
};
const date = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const templates = [
  "",
  "Olá, {{nome}}! Aqui é a equipe CarBlock. Podemos confirmar o melhor horário para a instalação?",
  "Olá, {{nome}}! Precisamos conversar sobre a atualização do seu plano de rastreamento. Pode nos responder por aqui?",
];
const field = "block border rounded-lg p-2 bg-background w-full my-1";
const card = "rounded-2xl border bg-card p-5 space-y-3";
export function MessageCron() {
  const call = useServerFn(messagesFn),
    cache = useQueryClient();
  const [filter, setFilter] = useState(""),
    [page, setPage] = useState(0),
    [body, setBody] = useState(""),
    [client, setClient] = useState(""),
    [when, setWhen] = useState("");
  const q = useQuery({
    queryKey: ["cron-wa", filter, page],
    queryFn: () => call({ data: { op: "list", filter, page } }),
    refetchInterval: 30000,
    retry: false,
  });
  const m = useMutation({
    mutationFn: (data: Parameters<typeof call>[0]["data"]) => call({ data }),
    retry: false,
    onSuccess: (_, x) => {
      if (x.op === "add") {
        setBody("");
        setWhen("");
        setClient("");
        setFilter("");
        setPage(0);
      }
      void cache.invalidateQueries({ queryKey: ["cron-wa"] });
    },
  });
  const d = q.data;
  if (!d) return <p>{q.error?.message ?? "Consultando fila…"}</p>;
  const s = d.settings,
    c = d.clients?.find((x) => x.id === client),
    text = body.replaceAll("{{nome}}", () => c?.name ?? "").trim();
  const total = filter
    ? (d.counts?.[filter] ?? 0)
    : Object.values(d.counts ?? {}).reduce((a, b) => a + b, 0);
  return (
    <section className="space-y-4 text-sm">
      <div className={card}>
        <h2 className="font-semibold text-lg">
          Agendamentos de WhatsApp · {s.enabled ? "Ativos" : "Pausados"}
        </h2>
        <p>
          Última execução do cron · {d.last ? date(d.last) : "aguardando"} · Horário de Brasília
        </p>
        <p>
          Segunda a sexta, exceto feriados do calendário de avisos. Fora da janela, a mensagem
          aguarda o próximo horário permitido. O horário agendado é o primeiro possível. Revise os
          atrasados antes de retomar.
        </p>
        <form
          key={JSON.stringify(s)}
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              start = String(f.get("start")),
              end = String(f.get("end")),
              enabled = f.has("enabled"),
              gap = Number(f.get("gap"));
            if (
              await decide(
                enabled ? "Ativar envios pelo WhatsApp?" : "Salvar com a fila pausada?",
                enabled
                  ? "Mensagens já agendadas poderão sair automaticamente. Confirme que o teste interno funcionou."
                  : "Os agendamentos serão mantidos.",
              )
            )
              m.mutate({ op: "settings", start, end, enabled, gap });
          }}
        >
          {(["start", "end"] as const).map((k) => (
            <label key={k}>
              {k === "start" ? "Início" : "Fim"}
              <input
                required
                className={field}
                name={k}
                type="time"
                min="09:00"
                max="18:00"
                defaultValue={(k === "start" ? s.start_at : s.end_at).slice(0, 5)}
              />
            </label>
          ))}
          <label>
            Intervalo em minutos
            <input
              className={field}
              name="gap"
              required
              type="number"
              min={3}
              max={120}
              defaultValue={s.gap}
            />
          </label>
          <label>
            <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Ativar cron de
            envios
          </label>
          <Button disabled={m.isPending}>Salvar horários</Button>
        </form>
        <small>Janela de 15 minutos ou mais, entre 9h e 18h. Intervalo de 3 a 120 minutos.</small>
      </div>
      <form
        className={card}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!c || !text) return;
          const form = e.currentTarget;
          const data = {
            op: "add" as const,
            customer: c.id,
            phone: c.phone,
            date: when,
            body: text,
            consent: true as const,
          };
          if (
            await decide(
              "Agendar para " + c.name + "?",
              "+" + c.phone + " · " + when.replace("T", " ") + " (Brasília)\n" + text,
            )
          )
            m.mutate(data, { onSuccess: () => form.reset() });
        }}
      >
        <h3 className="font-semibold">Programar mensagem individual</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <label>
            Cliente e WhatsApp
            <select
              required
              className={field}
              value={client}
              onChange={(e) => setClient(e.target.value)}
            >
              <option value="">Selecione um cliente</option>
              {d.clients?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · +{x.phone}
                </option>
              ))}
            </select>
          </label>
          <label>
            Data e hora de Brasília
            <input
              className={field}
              type="datetime-local"
              required
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
          </label>
        </div>
        <label>
          Modelo
          <select className={field} onChange={(e) => setBody(e.target.value)}>
            {templates.map((t, i) => (
              <option key={i} value={t}>
                {["Texto livre", "Agendar instalação", "Atualização do plano"][i]}
              </option>
            ))}
          </select>
        </label>
        <textarea
          aria-label="Mensagem"
          className={field}
          required
          maxLength={2000}
          rows={3}
          value={body}
          placeholder="Escreva a mensagem. Use {{nome}} para inserir o nome do cliente."
          onChange={(e) => setBody(e.target.value)}
        />
        {c && text && (
          <p className="whitespace-pre-wrap break-words bg-muted p-3 rounded-lg">{text}</p>
        )}
        <label className="block">
          <input required type="checkbox" key={client + when + body} /> Confirmei o número e a
          autorização do cliente para este aviso.
        </label>
        <Button disabled={m.isPending || !text || text.length > 2000 || /[{}]/.test(text)}>
          Revisar e agendar
        </Button>
      </form>
      <p role="status" className="sticky bottom-2 bg-card text-primary">
        {m.error?.message ??
          (m.isSuccess ? "Alteração registrada." : m.isPending ? "Salvando…" : "")}
      </p>
      <div className={card}>
        <h3 className="font-semibold">Fila e histórico</h3>
        <div className="flex gap-2 flex-wrap">
          {Object.entries({ "": "Todas", ...labels }).map(([k, v]) => (
            <Button
              key={k}
              variant={filter === k ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setFilter(k);
                setPage(0);
              }}
            >
              {v}{" "}
              {k ? (d.counts?.[k] ?? 0) : Object.values(d.counts ?? {}).reduce((a, b) => a + b, 0)}
            </Button>
          ))}
        </div>
        {!total && <p>Nenhuma mensagem nesta seleção.</p>}
        {d.rows?.map((r) => (
          <article className="border-t pt-3 space-y-1" key={r.id}>
            <strong>
              {r.client} · +{r.phone}
            </strong>
            <p>
              Agendada para {date(r.due)} por {r.author}
            </p>
            <p
              className={
                ["failed", "unknown"].includes(r.state) ? "text-destructive" : "text-primary"
              }
            >
              {labels[r.state]} {r.attempted && " · " + date(r.attempted)} {r.detail}
            </p>
            <details>
              <summary>Ver mensagem</summary>
              <p className="whitespace-pre-wrap break-words">{r.body}</p>
            </details>
            {r.state === "pending" && (
              <Button
                disabled={m.isPending}
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (await decide("Cancelar agendamento?", r.client + " · " + date(r.due)))
                    m.mutate({ op: "cancel", id: r.id });
                }}
              >
                Cancelar agendamento
              </Button>
            )}
          </article>
        ))}
        <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
          Anterior
        </Button>{" "}
        <Button
          variant="outline"
          disabled={(page + 1) * 25 >= total}
          onClick={() => setPage(page + 1)}
        >
          Próxima
        </Button>
      </div>
    </section>
  );
}
