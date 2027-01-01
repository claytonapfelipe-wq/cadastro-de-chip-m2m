import { fleet } from "@/lib/use-fleet";
import { messagingPhone } from "@/lib/messaging-phone";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { campaignFn, recentSamplesFn } from "@/lib/api/campaign.functions";
import { decide } from "@/lib/decision";
import { Button } from "@/components/ui/button";
const field = "block w-full p-2 my-1 bg-background rounded-lg border";
const box = "rounded-2xl border bg-card p-5 space-y-4 min-w-0";
const bubble = "p-4 bg-muted rounded-xl break-words whitespace-pre-wrap";
function Editor({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <div>
      <label>
        Mensagem
        <textarea
          className={field}
          rows={7}
          value={value}
          maxLength={2000}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Olá! 😊 Temos um aviso importante…"
        />
      </label>
      <div className="flex flex-wrap gap-1 items-center">
        {["😊", "👋", "🚗", "📡", "💙", "✅", "⚠️", "📅", "🔔", "💳", "📌", "🙏"].map((x) => (
          <button
            type="button"
            className="rounded-lg p-1 hover:bg-muted text-lg"
            key={x}
            disabled={value.length + x.length > 2000}
            onClick={() => onChange(value + x)}
          >
            {x}
          </button>
        ))}
        <span className="ml-auto text-xs">{value.length}/2000</span>
      </div>
    </div>
  );
}
import { toast } from "sonner";
import { z } from "zod";
function statusText(r: { state: string; mail: string | null; http: number | null }) {
  const whatsapp: Record<string, string> = {
    accepted: "aceito pela W-API. Entrega ainda não confirmada.",
    offline: "não enviado. Confira a conexão.",
    refused: "recusado pela W-API.",
    invalid: "não enviado. Confira se o destino difere do remetente.",
    mismatch: "não enviado. Número financeiro divergente.",
    unknown: "resultado incerto. Confira antes de repetir.",
    duplicate: "pedido já processado. Nenhum novo envio.",
    wait: "não enviado. Aguarde o intervalo.",
  };
  return (
    "WhatsApp · " +
    (whatsapp[r.state] ?? "Falha de envio.") +
    (r.http ? " HTTP " + r.http : "") +
    "\nE-mail · " +
    (r.mail ?? (r.state === "duplicate" || r.state === "wait" ? "não reenviado" : "não solicitado"))
  );
}
function Sample({ body }: { body: string }) {
  const [email, setEmail] = useState("");
  const [phone, set] = useState(""),
    [consent, allow] = useState(false);
  const call = useServerFn(campaignFn);
  const cache = useQueryClient();
  const test = useMutation({
    onSuccess: (r) => {
      const message = statusText(r);
      if (r.state === "accepted" && (!r.mail || r.mail === "aceito")) toast.success(message);
      else toast.warning(message, { duration: 9000 });
    },
    onError: () =>
      toast.error("Não foi possível confirmar o teste. Confira o histórico antes de repetir."),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: ["msg-samples"] });
    },
    mutationFn: (dest: string) =>
      call({
        data: {
          op: "sample",
          request: crypto.randomUUID(),
          phone: dest,
          body,
          consent: true,
          ...(email.trim() ? { email: email.trim() } : {}),
        },
      }),
    retry: false,
  });
  const dest = messagingPhone(phone);
  const issue = !dest
    ? "Informe um WhatsApp brasileiro válido com DDD."
    : email.trim() && !z.string().email().max(254).safeParse(email.trim()).success
      ? "Corrija o e-mail ou deixe o campo vazio."
      : !body.trim()
        ? "Digite a mensagem."
        : /[{}]/.test(body) || body.includes("[faltando ")
          ? "Preencha as variáveis antes de enviar."
          : body.length > 2000
            ? "Limite de 2.000 caracteres."
            : "";
  return (
    <div className="border-t pt-3 space-y-2">
      <h3 className="font-semibold">Teste pelo WhatsApp e e-mail opcional</h3>
      <p>
        Disponível 24 horas, mesmo com a fila pausada. O intervalo das campanhas não se aplica aos
        testes.
      </p>
      <label className="block">
        Celular de teste com DDD
        <input
          disabled={test.isPending}
          className={field}
          type="tel"
          value={phone}
          onBlur={() => {
            if (dest) set(dest);
          }}
          placeholder="(41) 99999-9999"
          onChange={(e) => {
            set(e.target.value.replace(/[\s().-]/g, "").replace(/^\+/, ""));
            allow(false);
            test.reset();
          }}
        />
      </label>
      <label className="block">
        E-mail de teste (opcional)
        <input
          type="email"
          className={field}
          value={email}
          disabled={test.isPending}
          onChange={(e) => {
            setEmail(e.target.value);
            allow(false);
            test.reset();
          }}
          placeholder="Deixe vazio para testar só o WhatsApp"
        />
      </label>
      <label className="block">
        <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} /> Tenho
        autorização para enviar o teste aos destinos informados.
      </label>
      {dest && (
        <p>
          Destino do WhatsApp · <strong>{dest}</strong>
        </p>
      )}
      {issue && (
        <p role="alert" className="text-destructive">
          Não enviado · {issue}
        </p>
      )}
      <Button
        disabled={test.isPending || !consent || !!issue}
        onClick={async () => {
          if (
            await decide(
              "Enviar um teste agora para +" +
                dest +
                (email.trim() ? " e " + email.trim() : "") +
                "?",
              body,
            )
          ) {
            allow(false);
            test.mutate(dest);
          }
        }}
      >
        {test.isPending ? "Enviando…" : "Enviar mensagem de teste"}
      </Button>
      {test.isPending && <p role="status">Aguardando resposta dos serviços…</p>}
      {test.error && (
        <p role="alert" className="text-destructive">
          Sem confirmação. Confira os últimos testes antes de repetir. {test.error.message}
        </p>
      )}
      {test.data && (
        <p role="status" className="whitespace-pre-line rounded-lg p-3 bg-muted">
          {statusText(test.data)}
        </p>
      )}
    </div>
  );
}
export function TestMessage() {
  const recent = useServerFn(recentSamplesFn);
  const log = useQuery({
    queryKey: ["msg-samples"],
    queryFn: () => recent(),
    refetchInterval: 30000,
    retry: false,
  });

  const [text, write] = useState("");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className={box}>
        <h2 className="text-lg font-semibold">Mensagem de teste</h2>
        <Editor value={text} onChange={write} />
        <p>Use texto livre e emojis. Para testar variáveis, use a prévia de uma campanha.</p>
      </div>
      <div className={box}>
        <h3 className="font-semibold">Prévia</h3>
        <p className={bubble}>{text || "Sua mensagem aparecerá aqui."}</p>
        <Sample body={text} />
        <div className="border-t pt-3 space-y-2">
          <h3 className="font-semibold">Últimos testes da Mensageria</h3>
          <p className="text-xs">
            O aceite indica que o serviço recebeu o pedido. Confirme a entrega no destino.
          </p>
          {log.error?.message}
          {log.data?.map((x) => (
            <div key={x.time} className="text-xs border-t pt-2">
              <p>
                {new Date(x.time).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} ·
                final {x.phone}
              </p>
              WhatsApp ·{" "}
              {x.state === "accepted"
                ? "aceito"
                : x.state === "unknown"
                  ? "a conferir"
                  : "falha (" + x.state + ")"}{" "}
              {x.mail && " | E-mail · " + x.mail}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
type Contact = {
  id: string;
  name: string;
  kind: string;
  email?: string | null | undefined;
  phone?: string | null | undefined;
};
type Model = {
  id: string;
  name: string;
  active: boolean;
  kind: string;
  revision: number;
  body: string;
  subject: string;
};
export function MessageCampaign({
  clients: allClients,
  models,
  preset,
}: {
  clients: Contact[];
  models: Model[];
  preset?: Model;
}) {
  const call = useServerFn(campaignFn),
    cache = useQueryClient();
  const [technology, setTechnology] = useState("");
  const targets = useQuery({
    queryKey: ["fleet", "targets"],
    enabled: !!technology,
    queryFn: () => fleet<{ id: string; kind: string; tech: string }[]>({ op: "targets" }),
  });
  const audienceIds = new Set(
    targets.data?.filter((t) => t.tech === technology).map((t) => t.kind + t.id),
  );
  const clients = technology
    ? allClients.filter((c) => audienceIds.has(c.kind + c.id))
    : allClients;
  const [audience, setAudience] = useState(preset?.kind ?? "cliente");
  const mixed = audience === "ambos";
  const matches = (kind: string) =>
    mixed ? kind === "cliente" || kind === "revendedor" : kind === audience;
  const group = mixed
    ? "clientes e revendedores"
    : audience === "revendedor"
      ? "revendedores"
      : "clientes";
  const [model, pick] = useState<Model | undefined>(preset),
    [title, name] = useState(preset?.name ?? ""),
    [body, write] = useState(preset?.body ?? ""),
    [subject, setSubject] = useState(preset?.subject ?? ""),
    [marked, select] = useState<string[]>([]),
    [search, find] = useState(""),
    [date, when] = useState(""),
    [index, view] = useState(0),
    [consent, allow] = useState(false),
    [request, key] = useState("");
  const list = useQuery({
    queryKey: ["campaigns"],
    enabled: !preset,
    queryFn: async () => (await call({ data: { op: "list" } })).campaigns,
    refetchInterval: 30000,
  });
  const mutate = useMutation({
    mutationFn: (data: Parameters<typeof call>[0]["data"]) => call({ data }),
    retry: false,
    onSuccess: (_, x) => {
      if (x.op !== "preview") {
        void cache.invalidateQueries({ queryKey: ["campaigns"] });
        void cache.invalidateQueries({ queryKey: ["cron-wa"] });
      }
      if (x.op === "schedule") {
        select([]);
        allow(false);
        when("");
      }
    },
  });
  const rows = mutate.data?.preview?.rows ?? [],
    row = rows[index],
    bad = rows.filter((x) => x.reason);
  function reset() {
    mutate.reset();
    allow(false);
    view(0);
  }
  const eligible = (c: Contact) =>
    !!c.name.trim() &&
    !!messagingPhone(c.phone ?? "") &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(c.email ?? "");
  const results = clients.filter(
    (c) =>
      matches(c.kind) &&
      [c.name, c.phone, c.email].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  const contacts = new Map(clients.filter((c) => matches(c.kind)).map((c) => [c.id, c]));
  const seen = new Set<string>();
  const ids = marked.filter((id) => {
    const contact = contacts.get(id);
    if (!contact || !eligible(contact)) return false;
    const phone = messagingPhone(contact.phone ?? "");
    if (seen.has(phone)) return false;
    seen.add(phone);
    return true;
  });
  const selected = new Set(marked);
  const ready = new Set(ids);
  const skipped = marked.length - ids.length;
  const resellerPhones = new Set(
    clients
      .filter((c) => c.kind === "revendedor" && eligible(c))
      .map((c) => messagingPhone(c.phone ?? "")),
  );
  const shared = new Set(
    marked.filter((id) => resellerPhones.has(messagingPhone(contacts.get(id)?.phone ?? ""))),
  );
  const sharedCount = ids.filter((id) => shared.has(id)).length;
  const draft = {
    mixed,
    model: model?.id ?? "",
    revision: model?.revision ?? 0,
    ids,
    body,
    subject,
  };
  return (
    <div className="space-y-4">
      <fieldset
        disabled={mutate.isPending}
        className="grid gap-4 xl:grid-cols-2 items-start min-w-0"
      >
        <div className={box}>
          {!preset && (
            <>
              {" "}
              <h2 className="text-lg font-semibold">Nova campanha</h2>
              <label className="block">
                Nome da campanha
                <input
                  className={field}
                  maxLength={100}
                  value={title}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label className="block">
                Público
                <select
                  className={field}
                  value={audience}
                  onChange={(e) => {
                    reset();
                    select([]);
                    find("");
                    pick(undefined);
                    write("");
                    setSubject("");
                    setAudience(e.target.value);
                  }}
                >
                  <option value="cliente">Clientes</option>
                  <option value="revendedor">Revendedores</option>
                  <option value="ambos">Clientes e revendedores</option>
                </select>
              </label>
              <label className="block">
                Tecnologia do rastreador
                <select
                  className={field}
                  value={technology}
                  onChange={(e) => {
                    reset();
                    select([]);
                    setTechnology(e.target.value);
                  }}
                >
                  <option value="">Todas</option>
                  <option>2G</option>
                  <option>4G</option>
                  <option value="Revisar">A conferir</option>
                </select>
              </label>
              {technology && (
                <p>
                  {targets.isError
                    ? "Falha ao consultar equipamentos"
                    : targets.isPending
                      ? "Consultando equipamentos…"
                      : "Somente vínculos ativos. Confira as prévias."}
                </p>
              )}
              {["2G", "4G"].includes(technology) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    reset();
                    write(body + "\n{{lista_equipamentos_" + technology.toLowerCase() + "}}");
                  }}
                >
                  Inserir lista {technology} na mensagem
                </Button>
              )}
              <label className="block">
                Modelo para {group}
                <select
                  className={field}
                  value={model?.id ?? ""}
                  onChange={(e) => {
                    reset();
                    const m = models.find((x) => x.id === e.target.value);
                    pick(m);
                    write(m?.body ?? "");
                    setSubject(m?.subject ?? "");
                  }}
                >
                  <option value="">Selecione um modelo ativo</option>
                  {models
                    .filter((m) => matches(m.kind) && m.active)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              {model && (
                <>
                  <p>
                    Edite o texto desta campanha sem alterar o modelo. Desativar o modelo cancela os
                    envios pendentes.
                  </p>
                  <label className="block">
                    Assunto do e-mail
                    <input
                      className={field}
                      value={subject}
                      maxLength={160}
                      onChange={(e) => {
                        reset();
                        setSubject(e.target.value);
                      }}
                    />
                  </label>
                  <Editor
                    value={body}
                    onChange={(v) => {
                      reset();
                      write(v);
                    }}
                  />
                </>
              )}
            </>
          )}{" "}
          <h3 className="font-semibold">
            Destinatários · {group} · {marked.length} selecionados
          </h3>
          <input
            type="search"
            className={field}
            placeholder="Buscar nome, WhatsApp ou e-mail"
            aria-label={"Buscar " + group}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                reset();
                select([...new Set([...marked, ...results.map((c) => c.id)])]);
              }}
            >
              {search.trim() ? "Selecionar todos do filtro" : "Selecionar todos os " + group}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                reset();
                select([]);
              }}
            >
              Limpar seleção
            </Button>
          </div>
          {audience === "cliente" && sharedCount > 0 && (
            <div className="rounded-lg border p-3 space-y-2">
              <p>
                {sharedCount} número(s) da seleção também estão no cadastro de revendedores. Se já
                incluiu essas pessoas em outra campanha, retire os números repetidos antes da
                prévia.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  reset();
                  select(marked.filter((id) => !shared.has(id)));
                }}
              >
                Retirar números de revendedores
              </Button>
            </div>
          )}
          {marked.length > 0 && (
            <div role="status" className="rounded-lg bg-muted p-3">
              <strong>
                {ids.length} prontos para envio · {skipped} fora do envio
              </strong>
              {skipped > 0 && (
                <p>
                  Somente contatos com WhatsApp e e-mail válidos entram na prévia e no agendamento.
                  Cada WhatsApp recebe uma vez.
                </p>
              )}
              {ids.length === 0 && (
                <p>Nenhum contato pronto. Corrija os dados indicados abaixo e volte a esta aba.</p>
              )}
            </div>
          )}
          {mixed && (
            <div className="rounded-lg bg-muted p-3">
              <p>
                Use <code>{"{{cliente_nome}}"}</code> ou <code>{"{{revendedor_nome}}"}</code> para
                personalizar o nome nos dois grupos.
              </p>
              {["cliente", "revendedor"].map((kind) => {
                const all = clients.filter((c) => c.kind === kind);
                return (
                  <p key={kind}>
                    {kind === "cliente" ? "Clientes" : "Revendedores"} ·{" "}
                    {all.filter((c) => ready.has(c.id)).length} de {all.length} prontos ·{" "}
                    {all.filter((c) => !eligible(c)).length} com contato incompleto ou inválido
                  </p>
                );
              })}
            </div>
          )}
          {results.some((c) => c.kind === "revendedor" && !eligible(c)) && (
            <p role="status">
              Confira o e-mail e o número com DDD em Telefone ou Contato dos revendedores marcados
              para revisão.
            </p>
          )}
          <div className="max-h-64 overflow-auto divide-y">
            {results.map((c) => (
              <div key={c.id} className="py-2 break-words">
                <label className="block">
                  <input
                    type="checkbox"

                    checked={selected.has(c.id)}
                    onChange={(e) => {
                      reset();
                      select(
                        e.target.checked ? [...marked, c.id] : marked.filter((x) => x !== c.id),
                      );
                    }}
                  />{" "}
                  {c.name} {mixed && " · " + c.kind}
                  <span className="block text-xs ml-5">
                    {c.phone || "WhatsApp ausente ou inválido"} · {c.email || "Sem e-mail"}{" "}
                    {!eligible(c) && " · Revisar contato"}
                    {selected.has(c.id) &&
                      !ready.has(c.id) &&
                      (eligible(c) ? " · WhatsApp repetido, fora do envio" : " · Fora do envio")}
                  </span>
                </label>
                {c.kind === "revendedor" && !eligible(c) && (
                  <a
                    className="ml-5 text-xs underline text-primary"
                    href={"/revendedores/" + encodeURIComponent(c.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Corrigir cadastro em outra aba
                  </a>
                )}
              </div>
            ))}
          </div>
          {marked.length > 0 && !model && (
            <p role="status">Selecione um modelo ativo acima para liberar a prévia.</p>
          )}
          <Button
            disabled={!model || !ids.length || !body.trim() || !subject.trim() || ids.length > 2000}
            onClick={() => {
              reset();
              key(crypto.randomUUID());
              mutate.mutate({ op: "preview", ...draft });
            }}
          >
            Visualizar mensagens ({ids.length})
          </Button>
        </div>
        <div className={box}>
          <h2 className="text-lg font-semibold">Revisar e programar</h2>
          {!row && <p>Selecione os {group} e gere as prévias. Nenhuma mensagem sai nessa etapa.</p>}
          {row && (
            <>
              <label className="block">
                Prévia {index + 1} de {rows.length}
                <select
                  value={index}
                  className={field}
                  onChange={(e) => view(Number(e.target.value))}
                >
                  {rows.map((x, i) => (
                    <option value={i} key={x.id}>
                      {x.reason ? "⚠ " : ""}
                      {x.name} · {x.phone}
                    </option>
                  ))}
                </select>
              </label>
              <p className="break-words">
                {row.email} · +{row.phone}
              </p>
              <strong>{row.subject}</strong>
              <p className={bubble}>{row.body}</p>
              {row.reason ? (
                <p className="text-destructive">{row.reason}</p>
              ) : (
                <Sample key={request + row.id} body={row.body ?? ""} />
              )}
              {bad.length ? (
                <p className="text-destructive">
                  {bad.length} prévias com pendências. Revise os itens marcados com ⚠.
                </p>
              ) : (
                <>
                  <label className="block">
                    Início solicitado em Brasília · a fila respeita os horários configurados e pausa
                    nos fins de semana e feriados.
                    <input
                      type="datetime-local"
                      className={field}
                      value={date}
                      onChange={(e) => {
                        when(e.target.value);
                        allow(false);
                      }}
                    />
                  </label>
                  <p>
                    Um destinatário por vez, seguindo a aba Horários. A fila retoma no próximo dia
                    permitido.
                  </p>
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => allow(e.target.checked)}
                    />{" "}
                    Revisei os contatos e confirmo que todos autorizaram o aviso por WhatsApp e
                    e-mail.
                  </label>
                  <Button
                    disabled={!title.trim() || !consent}
                    onClick={async () => {
                      if (
                        await decide(
                          "Agendar para " + ids.length + " destinatários?",
                          title +
                            (skipped ? " · " + skipped + " fora do envio" : "") +
                            " · WhatsApp + e-mail · " +
                            (date.replace("T", " ") || "Próximo horário permitido"),
                        )
                      )
                        mutate.mutate({
                          ...draft,
                          op: "schedule",
                          id: request,
                          snapshot: mutate.data!.preview!.snapshot,
                          title,
                          consent: true,
                          date: date || null,
                        });
                    }}
                  >
                    {preset ? "Programar mensagens" : "Agendar campanha"}
                  </Button>
                </>
              )}
            </>
          )}
          <p role="status">
            {mutate.error?.message ||
              (mutate.isPending
                ? "Processando…"
                : mutate.isSuccess && !mutate.data.preview
                  ? mutate.variables?.op === "outside"
                    ? "Horário da campanha atualizado."
                    : mutate.data.count +
                      (mutate.variables.op === "cancel"
                        ? " agendamentos cancelados."
                        : " agendamentos registrados.")
                  : "")}
          </p>
        </div>
      </fieldset>
      {!preset && (
        <div className={box}>
          <h3 className="font-semibold">Campanhas recentes</h3>
          {list.error?.message}
          {list.data?.length === 0 && "Nenhuma campanha registrada."}
          {list.data?.map((x) => (
            <article className="border-t pt-3" key={x.id}>
              <strong>{x.title}</strong> · {x.author} · Início solicitado em Brasília ·{" "}
              {new Date(x.due).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
              <p>
                {x.total} destinatários · {x.pending} pendentes · {x.sent} aceitas nos dois canais ·{" "}
                {x.errors} a revisar · {x.cancelled} canceladas
              </p>
              {x.pending > 0 && x.timing && (
                <p role="status" className="my-2 rounded-lg bg-muted p-3">
                  <strong>{x.timing.reason}</strong>
                  {x.timing.opening && (
                    <>
                      {" "}
                      · Próxima janela a partir de{" "}
                      {new Date(x.timing.opening).toLocaleString("pt-BR", {
                        timeZone: "America/Sao_Paulo",
                        dateStyle: "short",
                        timeStyle: "short",
                      })}{" "}
                      (Brasília). Os envios seguem a ordem e o intervalo da fila.
                    </>
                  )}
                </p>
              )}
              {x.pending > 0 && (
                <Button
                  type="button"
                  className="mr-2"
                  size="sm"
                  variant="outline"
                  disabled={mutate.isPending}
                  onClick={async () => {
                    if (
                      await decide(
                        x.outside
                          ? "Voltar ao horário normal?"
                          : "Autorizar envio fora do horário?",
                        x.title +
                          " · " +
                          x.pending +
                          " pendentes. " +
                          (x.outside
                            ? "As próximas mensagens seguirão os horários gerais."
                            : "Somente esta campanha poderá enviar WhatsApp e e-mail à noite, em feriados e fins de semana. Se o início já passou, a fila poderá começar no próximo minuto. O intervalo será mantido."),
                      )
                    )
                      mutate.mutate({
                        op: "outside",
                        id: x.id,
                        enabled: !x.outside,
                        consent: true,
                      });
                  }}
                >
                  {x.outside ? "Voltar ao horário normal" : "Autorizar fora do horário"}
                </Button>
              )}
              {x.pending > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={mutate.isPending}
                  onClick={async () => {
                    if (await decide("Cancelar os envios pendentes?", x.title))
                      mutate.mutate({ op: "cancel", id: x.id });
                  }}
                >
                  Cancelar pendentes
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
