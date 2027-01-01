import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { teamFn, type TeamInput } from "@/lib/api/team.functions";
import { teamFeatures } from "@/lib/user-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { QualityReview } from "./QualityReview";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
type Item = { name: string; id: string };
type Model = Item & { revision: number; approved: boolean };
type Admin = { users: (Item & { blocked: string[] })[] | null; models: Model[] | null };
type Contact = Item & { phone: string; email: string };
type Preview = { subject: string; body: string; phone: string; email: string };
type Entry = {
  id: string;
  client: string;
  created: string;
  state: string;
  detail: string;
  wa: string;
  mail: string;
};
const box = "rounded-xl border bg-card p-4 space-y-3 text-sm";
const field = "w-full rounded-lg border p-2 bg-background";
function useRead<T>(data: TeamInput, enabled = true) {
  return useQuery({
    queryKey: ["team", data],
    queryFn: async () => (await teamFn({ data })) as T,
    enabled,
    retry: false,
  });
}
export function TeamPermissions() {
  const cache = useQueryClient();
  const info = useRead<Admin>({ op: "admin" });
  const save = useMutation({
    mutationFn: (data: TeamInput) => teamFn({ data }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["team"] });
      toast.success("Permissões atualizadas");
    },
    onError: () => toast.error("Não foi possível salvar. Confira o PIN e atualize a página."),
  });
  if (!info.data)
    return <p>{info.isError ? "Erro ao consultar permissões." : "Carregando equipe…"}</p>;
  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <section className={box}>
        <h2 className="font-semibold">Acessos individuais</h2>
        <p>
          Novos colaboradores começam com estes acessos. Cada alteração é salva após confirmar o
          PIN.
        </p>
        {info.data.users?.map((u) => (
          <details key={u.id} className="border-t pt-3">
            <summary className="cursor-pointer font-medium">{u.name}</summary>
            {Object.entries(teamFeatures).map(([key, title]) => (
              <label key={key} className="flex gap-2 mt-3">
                <input
                  disabled={save.isPending}
                  type="checkbox"
                  checked={!u.blocked.includes(key)}
                  onChange={(e) =>
                    save.mutate({
                      op: "permissions",
                      target: u.id,
                      blocked: e.target.checked
                        ? u.blocked.filter((x) => x !== key)
                        : [...u.blocked, key],
                    })
                  }
                />
                {title}
              </label>
            ))}
          </details>
        ))}
      </section>
      <section className={box}>
        <h2 className="font-semibold">Modelos para envio individual</h2>
        <p>
          Marque os modelos autorizados para toda a equipe. Após editar um modelo, aprove a nova
          versão.
        </p>
        {info.data.models?.map((m) => (
          <label className="flex gap-2" key={m.id}>
            <input
              type="checkbox"
              checked={m.approved}
              disabled={save.isPending}
              onChange={(e) =>
                save.mutate({
                  op: "approve",
                  target: m.id,
                  revision: m.revision,
                  approved: e.target.checked,
                })
              }
            />
            {m.name}
          </label>
        ))}
      </section>
    </div>
  );
}
export function StaffPanel() {
  const { data, isError } = useRead<{
    quality: boolean;
    send: boolean;
    history: boolean;
    done: number | null;
  }>({ op: "access" });
  const [tab, set] = useState("");
  if (!data) return isError ? <p>Falha ao consultar acessos da equipe.</p> : null;
  return (
    <section className={box}>
      <div className="flex flex-wrap gap-3 items-center">
        <h2 className="font-semibold">Minha operação</h2>
        {data.done !== null && (
          <span>Minhas tarefas de equipe concluídas em 30 dias · {data.done}</span>
        )}
        {data.quality && <QualityReview />}
        {data.send && (
          <Button size="sm" onClick={() => set(tab === "send" ? "" : "send")}>
            Mensagem individual
          </Button>
        )}
        {data.history && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => set(tab === "history" ? "" : "history")}
          >
            Histórico de envios
          </Button>
        )}
      </div>
      {data.history && tab === "history" && <History />}
      {data.send && tab === "send" && <Send />}
    </section>
  );
}
function History() {
  const q = useRead<Entry[]>({ op: "history" });
  return (
    <div className="max-h-80 overflow-auto">
      <Button size="sm" variant="outline" onClick={() => q.refetch()}>
        Atualizar últimos 100 envios
      </Button>
      {q.isError
        ? " Falha ao consultar."
        : q.data?.length === 0
          ? " Nenhum envio."
          : q.data?.map((e) => (
              <p className="py-2 border-b" key={e.id}>
                {formatDateTimeBR(e.created)} · {e.client} ·{" "}
                {(
                  {
                    pending: "Pendente",
                    sent: "Aceita",
                    failed: "Falhou",
                    unknown: "A conferir",
                    cancelled: "Cancelada",
                    sending: "Enviando",
                  } as Record<string, string>
                )[e.state] ?? e.state}{" "}
                · {e.detail || [e.wa, e.mail].filter(Boolean).join(" / ")}
              </p>
            ))}
    </div>
  );
}
function Send() {
  const models = useRead<Model[]>({ op: "models" });
  const [id, set] = useState("");
  const model = models.data?.find((m) => m.id === id);
  return (
    <div className="max-w-xl space-y-3">
      <label>
        Modelo aprovado
        <select className={field} value={id} onChange={(e) => set(e.target.value)}>
          <option value="">
            {models.isError
              ? "Erro ao consultar modelos"
              : models.data?.length === 0
                ? "Aguardando aprovação de modelos pelo administrador"
                : "Selecione um modelo"}
          </option>
          {models.data?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {model && <Recipient key={id + model.revision} model={model} />}
    </div>
  );
}
function Recipient({ model }: { model: Model }) {
  const [q, search] = useState("");
  const [recipient, set] = useState("");
  const base = { model: model.id, revision: model.revision };
  const people = useRead<Contact[]>({ ...base, op: "search", q }, q.trim().length >= 2);
  const preview = useRead<Preview>({ ...base, op: "preview", recipient }, !!recipient);
  const send = useMutation({
    mutationFn: (data: TeamInput) => teamFn({ data }),
    onSuccess: () => {
      set("");
      search("");
      toast.success("Mensagem na fila. Consulte o histórico para conferir o resultado.");
    },
    onError: () =>
      toast.error("Envio não confirmado. Consulte o histórico antes de tentar novamente."),
  });
  return (
    <fieldset disabled={send.isPending} className="space-y-3">
      <input
        className={field}
        value={q}
        placeholder="Buscar por nome (mínimo 2 letras)"
        maxLength={100}
        onChange={(e) => {
          search(e.target.value);
          set("");
        }}
      />
      {people.isError && <p>Falha ao consultar contatos.</p>}
      {people.data && (
        <select
          className={field}
          aria-label="Destinatário"
          value={recipient}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">
            {people.data.length ? "Selecione um contato" : "Nenhum contato encontrado"}
          </option>
          {people.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.phone} · {c.email}
            </option>
          ))}
        </select>
      )}
      {preview.isError && <p>Confira o WhatsApp, o e-mail e os dados do modelo.</p>}
      {preview.data && (
        <div className={box}>
          <strong>{preview.data.subject}</strong>
          <p>
            {preview.data.phone} · {preview.data.email}
          </p>
          <p className="whitespace-pre-wrap break-words">{preview.data.body}</p>
          <p>Confirme que o contato autorizou o envio. A fila respeita os horários configurados.</p>
          <Button
            onClick={() =>
              send.mutate({ ...base, recipient, op: "send", ...preview.data, consent: true })
            }
          >
            Confirmar e agendar WhatsApp + e-mail
          </Button>
        </div>
      )}
    </fieldset>
  );
}
