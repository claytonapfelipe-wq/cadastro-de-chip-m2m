import { MessageStorage } from "./MessageStorage";
import { LineNotices } from "./LineNotices";
import { messagingPhone } from "@/lib/messaging-phone";
import { BellRules } from "./BellRules";
import { MessageCampaign, TestMessage } from "./MessageCampaign";
import { MessageVariables, PrintPreview } from "./MessageVariables";
import { variablesFn } from "@/lib/api/variables.functions";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { messagesFn } from "@/lib/api/messages.functions";
import { decide } from "@/lib/decision";
import { Button } from "@/components/ui/button";
const labels: Record<string, string> = {
  pending: "Agendadas",
  sending: "Em processamento",
  sent: "Aceitas nos dois canais",
  queued: "Na fila do provedor",
  failed: "Com erro",
  unknown: "A conferir",
  cancelled: "Canceladas",
};
const date = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const kinds = {
  cliente: "Clientes",
  revendedor: "Revendedores",
  equipe: "Equipe",
  fatura: "Faturas e pagamentos",
};
type Kind = keyof typeof kinds;
const fresh = {
  line_event: undefined as string | null | undefined,
  name: "",
  kind: "cliente" as Kind,
  subject: "",
  body: "",
  active: false,
  id: undefined as string | undefined,
  revision: undefined as number | undefined,
};
const counts = ["chips_total", "chips_ativos", "veiculos_ativos", "cancelamentos", "reativacoes"];
const keys = {
  cliente: ["cliente_nome", ...counts],
  revendedor: ["revendedor_nome", "competencia", "veiculos_entrada", "veiculos_saida", ...counts],
  equipe: ["colaborador_nome", "cancelamentos", "reativacoes"],
  fatura: ["cliente_nome", "fatura_valor", "fatura_vencimento", "link_pagamento"],
};
const field = "block border rounded-lg p-2 bg-background w-full my-1";
const card = "rounded-2xl border bg-card p-5 space-y-3";
export function MessageCron() {
  const call = useServerFn(messagesFn),
    cache = useQueryClient();
  const [filter, setFilter] = useState(""),
    [page, setPage] = useState(0),
    [tab, show] = useState("Modelos"),
    [draft, edit] = useState(fresh),
    [model, pick] = useState(""),
    [phone, setPhone] = useState(""),
    [client, setClient] = useState(""),
    [when, setWhen] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const original = useRef(fresh);
  async function openEditor(next: typeof fresh) {
    if (
      draft !== original.current &&
      !(await decide("Descartar alterações?", "As alterações ainda não salvas serão perdidas."))
    )
      return;
    original.current = next;
    edit(next);
    nameInput.current?.focus();
    nameInput.current?.scrollIntoView({ block: "center" });
  }
  const area = useRef<HTMLTextAreaElement>(null);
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
        show("Histórico");
        setWhen("");
        setClient("");
        setFilter("");
        setPage(0);
      }
      if (x.op === "save") {
        if (!x.id || x.id === draft.id) {
          original.current = fresh;
          edit(fresh);
        }
        toast.success(
          x.name + (x.active ? " · Modelo salvo e ativo" : " · Modelo salvo e inativo"),
        );
      }
      void cache.invalidateQueries({ queryKey: ["cron-wa"] });
    },
  });
  const d = q.data;
  const lastSeen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!d?.recent) return;
    const previous = lastSeen.current;
    lastSeen.current = new Set(d.recent.map((x) => x.id));
    if (!previous) return;
    for (const x of d.recent) {
      if (previous.has(x.id)) continue;
      const message = x.client + " · " + (x.detail || labels[x.state]);
      if (x.state === "sent") toast.success(message);
      else toast.warning(message, { duration: 10000 });
    }
  }, [d?.recent]);
  const variables = useServerFn(variablesFn);
  const catalog = useQuery({
    queryKey: ["msg-vars"],
    queryFn: async () => (await variables({ data: { op: "list" } })).items,
  });
  const current = d?.models.find((x) => x.id === model && x.active);
  const raw = current ? current.subject + "\n" + current.body : "";
  const values = useQuery({
    queryKey: ["msg-values", current?.kind, client, raw],
    enabled:
      !!client &&
      tab === "Programar" &&
      (current?.kind === "cliente" || current?.kind === "revendedor"),
    gcTime: 0,
    retry: false,
    queryFn: async () =>
      (
        await variables({
          data: {
            op: "resolve",
            kind: current?.kind === "cliente" ? "cliente" : "revendedor",
            recipient: client,
            body: raw,
          },
        })
      ).values,
  });
  if (!d) return <p>{q.error?.message ?? "Consultando fila…"}</p>;
  const s = d.settings,
    selected = d.models.find((x) => x.id === model && x.active),
    people = (d.clients ?? []).filter((x) => x.kind === selected?.kind),
    c = people.find((x) => x.id === client),
    dest = c?.kind === "equipe" ? messagingPhone(phone) : c?.phone,
    email = c?.email;
  const render = (v = "") =>
    v.replace(
      /\{\{(\w+)\}\}/g,
      (all, key) =>
        (Object.hasOwn(c?.vars ?? {}, key)
          ? c?.vars[key]
          : Object.hasOwn(values.data ?? {}, key)
            ? values.data?.[key]
            : null) || all,
    );
  const text = render(selected?.body),
    subject = render(selected?.subject);
  const valid = !!(
    c &&
    email &&
    /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) &&
    dest &&
    /^55\d{10,11}$/.test(dest) &&
    text &&
    text.length <= 2000 &&
    subject.length <= 200 &&
    !/[{}]/.test(text + subject) &&
    !(text + subject).includes("[faltando ") &&
    !/[\r\n]/.test(subject)
  );
  const allowed = draft.line_event?.startsWith("monthly_")
    ? [
        "colaborador_nome",
        "titular",
        "veiculo",
        "placa",
        "linha",
        "quantidade",
        "total",
        "valor",
        "competencia",
        "pendencia",
      ]
    : [
        "empresa_nome",
        "data_atual",
        ...(draft.kind === "equipe" && draft.line_event
          ? ["colaborador_nome", "data_envio"]
          : keys[draft.kind]),
        ...(draft.line_event
          ? [
              "linha",
              "iccid",
              "imei",
              "veiculo",
              "placa",
              ...(draft.kind === "equipe" ? [] : ["taxa"]),
              "prazo",
            ]
          : []),
        ...(draft.line_event ? [] : (catalog.data ?? []))
          .filter((x) => x.kind === draft.kind && x.active)
          .map((x) => x.code),
      ];
  const invalid = /[{}]/.test(
    (draft.subject + draft.body).replace(/\{\{(\w+)\}\}/g, (all, key) =>
      allowed.includes(key) ? "" : all,
    ),
  );
  const total = filter
    ? (d.counts?.[filter] ?? 0)
    : Object.values(d.counts ?? {}).reduce((a, b) => a + b, 0);
  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2">
        {[
          "Modelos",
          "Linhas",
          "Variáveis",
          "Teste",
          "Campanhas",
          "Programar",
          "Alertas",
          "Horários",
          "Histórico",
          "Armazenamento e limpeza",
        ].map((x) => (
          <Button
            key={x}
            variant={x === tab ? "default" : "outline"}
            onClick={() => {
              show(x);
              m.reset();
            }}
          >
            {x}
          </Button>
        ))}
      </div>
      <p className="font-semibold">
        WhatsApp + e-mail · {s.enabled ? "Fila ativa" : "Fila pausada"} · Brasília · Campanhas · 2 →
        4 → 3 → 1 min · Outros avisos · {s.gap} min
      </p>
      {tab === "Linhas" && <LineNotices clients={d.clients ?? []} labels={labels} />}
      {tab === "Teste" && <TestMessage />}
      {tab === "Campanhas" && (
        <MessageCampaign clients={d.clients ?? []} models={d.models.filter((x) => !x.line_event)} />
      )}
      {catalog.error && <p role="alert">Não foi possível carregar as variáveis.</p>}
      {tab === "Variáveis" &&
        (catalog.data ? (
          <MessageVariables items={catalog.data} models={d.models} clients={d.clients ?? []} />
        ) : (
          "Consultando variáveis…"
        ))}
      {tab === "Modelos" && (
        <div className="grid xl:grid-cols-[minmax(330px,2fr)_3fr] gap-4 items-start">
          <form
            className={card}
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                original.current.active &&
                !draft.active &&
                !(await decide(
                  "Salvar modelo inativo?",
                  "Os agendamentos pendentes deste modelo serão cancelados.",
                ))
              )
                return;
              m.mutate({ ...draft, op: "save" });
            }}
          >
            <h2 className="font-semibold text-lg">{draft.id ? "Editar modelo" : "Novo modelo"}</h2>
            <label className="block">
              Nome
              <input
                required
                maxLength={90}
                className={field}
                ref={nameInput}
                value={draft.name}
                onChange={(e) => edit({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="block">
              Função
              <select
                className={field}
                disabled={!!draft.id}
                value={draft.kind}
                onChange={(e) => edit({ ...draft, kind: e.target.value as Kind })}
              >
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Assunto do e-mail
              <input
                required
                maxLength={160}
                className={field}
                value={draft.subject}
                onChange={(e) => edit({ ...draft, subject: e.target.value })}
              />
            </label>
            <label className="block">
              Mensagem para os dois canais
              <textarea
                ref={area}
                required
                rows={10}
                maxLength={2000}
                className={field}
                value={draft.body}
                onChange={(e) => edit({ ...draft, body: e.target.value })}
              />
            </label>
            <p>Inserir variável no cursor</p>
            <div className="flex flex-wrap gap-1">
              {allowed.map((k) => (
                <button
                  className="rounded-full border px-2 py-1 text-xs hover:bg-muted"
                  type="button"
                  key={k}
                  onClick={() => {
                    const a = area.current!;
                    const token = "{{" + k + "}}",
                      i = a.selectionStart;
                    edit({
                      ...draft,
                      body: draft.body.slice(0, i) + token + draft.body.slice(a.selectionEnd),
                    });
                    requestAnimationFrame(() => {
                      a.focus();
                      a.setSelectionRange(i + token.length, i + token.length);
                    });
                  }}
                >
                  {"{{" + k + "}}"}
                </button>
              ))}
            </div>
            {invalid && <p className="text-destructive">Revise as variáveis desta função.</p>}
            {draft.kind === "fatura" ? (
              <p>Rascunho até a integração com o faturamento.</p>
            ) : (
              <label className="block">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => edit({ ...draft, active: e.target.checked })}
                />{" "}
                Modelo ativo
              </label>
            )}
            <Button disabled={m.isPending || invalid || draft.body.length > 2000}>
              {draft.id ? "Salvar alterações" : "Criar modelo"}
            </Button>{" "}
            <Button
              variant="outline"
              type="button"
              disabled={m.isPending}
              onClick={() => openEditor(fresh)}
            >
              {draft.id ? "Cancelar edição" : "Limpar campos"}
            </Button>
          </form>
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-lg">Modelos de mensagem</h2>
              <Button disabled={m.isPending} onClick={() => openEditor(fresh)}>
                + Novo modelo
              </Button>
            </div>
            <p>
              Ativar libera o uso do modelo. Em Programar, selecione um ou vários destinatários do
              público do modelo.
            </p>
            {d.models.map((x) => (
              <div
                key={x.id}
                className="flex flex-wrap justify-between items-center gap-2 border-t pt-3"
              >
                <div>
                  <strong>{x.name}</strong>
                  <p className="text-xs">
                    {kinds[x.kind]} · {x.active ? "Ativo" : "Inativo"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={m.isPending}
                    onClick={() => openEditor({ ...x, line_event: x.line_event })}
                  >
                    Editar
                  </Button>
                  {x.kind !== "fatura" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={m.isPending}
                      onClick={async () => {
                        if (draft.id === x.id && draft !== original.current) {
                          toast.warning("Salve ou cancele a edição antes de alterar o status.");
                          return;
                        }
                        if (
                          x.active &&
                          !(await decide(
                            "Desativar " + x.name + "?",
                            "Os agendamentos pendentes deste modelo serão cancelados.",
                          ))
                        )
                          return;
                        if (
                          !x.active &&
                          x.kind === "equipe" &&
                          !(await decide(
                            "Ativar alertas da equipe?",
                            "As inscrições existentes neste modelo voltarão a valer.",
                          ))
                        )
                          return;
                        m.mutate({ ...x, op: "save", active: !x.active });
                      }}
                    >
                      {x.active ? "Desativar" : "Ativar"}
                    </Button>
                  )}
                  {x.line_event && (
                    <span className="text-xs self-center">
                      Automático · {x.line_event.startsWith("monthly_") ? "Mensalidades" : "Linhas"}
                    </span>
                  )}
                  {x.active && !x.line_event && (
                    <Button
                      size="sm"
                      onClick={() => {
                        pick(x.id);
                        setClient("");
                        setPhone("");
                        show("Programar");
                      }}
                    >
                      Programar
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === "Horários" && (
        <div className={card}>
          <h2 className="font-semibold text-lg">
            Agendamentos · {s.enabled ? "Ativos" : "Pausados"}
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
                  enabled ? "Ativar WhatsApp e e-mail?" : "Salvar com a fila pausada?",
                  enabled
                    ? "Mensagens já agendadas poderão sair automaticamente. Confirme que o teste interno funcionou."
                    : "Os agendamentos serão mantidos.",
                )
              )
                m.mutate({
                  op: "settings",
                  start,
                  end,
                  enabled,
                  gap,
                  days: f.getAll("day").map(Number),
                });
            }}
          >
            <fieldset className="w-full">
              <legend>Dias úteis permitidos · selecione pelo menos um</legend>
              {["Seg", "Ter", "Qua", "Qui", "Sex"].map((x, i) => (
                <label key={x} className="mr-4">
                  <input
                    type="checkbox"
                    name="day"
                    value={i + 1}
                    defaultChecked={s.days.includes(i + 1)}
                  />{" "}
                  {x}
                </label>
              ))}
            </fieldset>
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
            <p className="w-full">
              Todas as campanhas seguem a sequência de 2, 4, 3 e 1 minuto entre destinatários. O
              ciclo se repete até o fim da campanha.
            </p>
            <label>
              Intervalo dos outros avisos em minutos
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
        </div>
      )}
      {tab === "Alertas" && (
        <BellRules people={(d.clients ?? []).filter((c) => c.kind === "equipe")} />
      )}
      {(tab === "Programar" ||
        (tab === "Alertas" &&
          d.models.some((x) => x.kind === "equipe" && !x.line_event && x.active))) && (
        <div className={card}>
          <h2 className="font-semibold text-lg">
            {tab === "Alertas" ? "Resumo diário de pendências" : "Programar mensagem"}
          </h2>
          {tab === "Alertas" && (
            <>
              <p>
                Ative um modelo de equipe. Cada colaborador inscrito recebe um resumo por dia
                permitido se houver chips em cancelamento ou com reativação solicitada.
              </p>
              {d.alerts.map((a) => (
                <div key={a.staff + a.model}>
                  {d.models.find((x) => x.id === a.model)?.name} ·{" "}
                  {d.clients?.find((x) => x.kind === "equipe" && x.id === a.staff)?.name} ·{" "}
                  {a.phone}{" "}
                  <Button
                    variant="outline"
                    disabled={m.isPending}
                    onClick={() =>
                      m.mutate({
                        op: "alert",
                        recipient: a.staff,
                        phone: a.phone,
                        model: a.model,
                        enabled: false,
                      })
                    }
                  >
                    Desativar
                  </Button>
                </div>
              ))}
            </>
          )}
          <label className="block">
            Modelo ativo
            <select
              className={field}
              value={model}
              onChange={(e) => {
                pick(e.target.value);
                setClient("");
                setPhone("");
              }}
            >
              <option value="">Escolha o modelo</option>
              {d.models
                .filter(
                  (x) => !x.line_event && x.active && (tab !== "Alertas" || x.kind === "equipe"),
                )
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {kinds[x.kind]} · {x.name}
                  </option>
                ))}
            </select>
          </label>
          {tab === "Programar" &&
            (selected?.kind === "cliente" || selected?.kind === "revendedor") && (
              <MessageCampaign
                key={selected.id + selected.revision}
                clients={d.clients ?? []}
                models={d.models}
                preset={selected}
              />
            )}
          {selected &&
            selected.kind === "equipe" &&
            (tab !== "Alertas" || selected.kind === "equipe") && (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    !valid ||
                    !dest ||
                    !email ||
                    !(await decide(
                      tab === "Alertas" ? "Ativar resumo diário?" : "Agendar nos dois canais?",
                      c?.name + " · +" + dest + " · " + email,
                    ))
                  )
                    return;
                  if (tab === "Alertas")
                    m.mutate({ op: "alert", recipient: client, model, phone: dest, enabled: true });
                  else
                    m.mutate({
                      op: "add",
                      recipient: client,
                      model,
                      revision: selected.revision,
                      phone: dest,
                      email,
                      date: when || null,
                      body: text,
                      subject,
                      consent: true,
                    });
                }}
              >
                <label className="block">
                  Destinatário
                  <select
                    required
                    className={field}
                    value={client}
                    onChange={(e) => {
                      setClient(e.target.value);
                      setPhone("");
                    }}
                  >
                    <option value="">Escolha o cadastro</option>
                    {people.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name} · {x.email || "Sem e-mail"}
                      </option>
                    ))}
                  </select>
                </label>
                {c?.kind === "equipe" && (
                  <label>
                    WhatsApp com DDD
                    <input
                      className={field}
                      value={phone}
                      onBlur={() => {
                        if (dest) setPhone(dest);
                      }}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                    />
                  </label>
                )}
                {tab === "Programar" && (
                  <label className="block">
                    Data e hora de Brasília · vazio para o próximo horário permitido
                    <input
                      className={field}
                      type="datetime-local"
                      value={when}
                      onChange={(e) => setWhen(e.target.value)}
                    />
                  </label>
                )}
                {c && (
                  <>
                    <p>
                      +{dest} · {email}
                    </p>
                    <p>
                      Dados de hoje. Veículos contam placas distintas em chips ativos. Agendamentos
                      individuais preservam a prévia.
                    </p>
                    <div className="bg-muted rounded-lg p-4 whitespace-pre-wrap break-words">
                      <strong>{subject}</strong>
                      <p>{text}</p>
                    </div>
                    {text.length > 2000 && (
                      <div>
                        <p>
                          Mensagem com {text.length} caracteres. O limite é 2.000. Reduza a lista ou
                          salve o relatório para compartilhar manualmente.
                        </p>
                        <PrintPreview value={subject + "\n\n" + text} />
                      </div>
                    )}
                    {values.isFetching ? (
                      <p>Carregando dados do cadastro…</p>
                    ) : values.error ? (
                      <p role="alert">Não foi possível conferir os dados.</p>
                    ) : (
                      !valid && (
                        <p className="text-destructive">
                          Confira telefone, e-mail e variáveis antes de agendar.
                        </p>
                      )
                    )}
                    <label className="block">
                      <input
                        key={client + model + tab + when + dest + email + text}
                        required
                        type="checkbox"
                      />{" "}
                      Confirmei os contatos e a autorização para os dois canais.
                    </label>
                    <Button disabled={!valid || m.isPending}>
                      {tab === "Alertas" ? "Ativar resumo diário" : "Revisar e agendar"}
                    </Button>
                  </>
                )}
              </form>
            )}
        </div>
      )}
      <p role="status" className="sticky bottom-2 bg-card text-primary">
        {m.error?.message ??
          (m.isSuccess ? "Alteração registrada." : m.isPending ? "Salvando…" : "")}
      </p>
      {tab === "Armazenamento e limpeza" && <MessageStorage />}
      {tab === "Histórico" && (
        <div className={card}>
          <MessageStorage compact onOpen={() => show("Armazenamento e limpeza")} />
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
                {k
                  ? (d.counts?.[k] ?? 0)
                  : Object.values(d.counts ?? {}).reduce((a, b) => a + b, 0)}
              </Button>
            ))}
          </div>
          {!total && <p>Nenhuma mensagem nesta seleção.</p>}
          {d.rows?.map((r) => (
            <article className="border-t pt-3 space-y-1" key={r.id}>
              <strong>
                {r.client} {r.phone && " · +" + r.phone} {r.email && " · " + r.email}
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
                <strong>{r.subject}</strong>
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
      )}
    </section>
  );
}
