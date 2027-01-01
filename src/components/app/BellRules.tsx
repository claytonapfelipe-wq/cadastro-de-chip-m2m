import { messagingPhone } from "@/lib/messaging-phone";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { bellFn, type BellRule } from "@/lib/api/bell.functions";
import { Button } from "@/components/ui/button";
import { decide } from "@/lib/decision";
const labels = {
  mensalidade: "Conferir mensalidade · Somente veículos que eu adicionei",
  linhas: "Equipe · Envio, conferência e conclusão de cancelamentos e reativações",
  conferencia: "Conferência de cancelamento",
  reativacao: "Reativação de chips",
  ativacao: "Prazo de ativação",
  estoque: "Estoque baixo ou zerado",
  tarefa: "Outras tarefas da equipe",
  aviso: "Avisos da administração",
};
const field = "block bg-background border rounded-lg p-2 my-1 w-full";
import { toast } from "sonner";
type Category = keyof typeof labels;
const keys = Object.keys(labels) as Category[];
export function useDirectory() {
  const call = useServerFn(bellFn),
    cache = useQueryClient();
  const list = useQuery({ queryKey: ["msg-bell"], queryFn: () => call({ data: { op: "list" } }) });
  const save = useMutation({
    mutationFn: ({
      rows,
      include = false,
      daily = null,
    }: {
      rows: BellRule[];
      include?: boolean;
      daily?: string | null;
    }) => call({ data: { op: "batch", rows, include, daily, consent: true } }),
    retry: false,
    onSuccess: (data) => {
      cache.setQueryData(["msg-bell"], data);
      void cache.invalidateQueries({ queryKey: ["cron-wa"] });
    },
    onError: () =>
      toast.error(
        "Nada confirmado. Atualize a lista e confira os contatos antes de tentar novamente.",
      ),
  });
  return { list, save };
}
export function StaffPhone({ id }: { id: string }) {
  const { list, save } = useDirectory();
  const r = list.data?.find((x) => x.staff === id);
  const [draft, set] = useState<string | null>(null);
  if (!r) return list.isError ? <p>WhatsApp indisponível</p> : null;
  const phone = messagingPhone(draft ?? "");
  return draft === null ? (
    <button className="text-primary text-sm underline" onClick={() => set(r.phone)}>
      WhatsApp · {r.phone ? "+" + r.phone + " · Editar" : "Cadastrar"}
    </button>
  ) : (
    <div className="text-sm">
      <label>
        WhatsApp com DDD
        <input type="tel" className={field} value={draft} onChange={(e) => set(e.target.value)} />
      </label>
      <Button
        type="button"
        size="sm"
        disabled={!phone || save.isPending}
        onClick={async () => {
          if (
            await decide(
              "Salvar WhatsApp da equipe?",
              r.name +
                " · +" +
                phone +
                " · Confirmo a autorização para este número. A alteração vale também para os alertas ativos.",
            )
          )
            save.mutate(
              { rows: [{ ...r, phone }] },
              {
                onSuccess: () => {
                  set(null);
                  toast.success("WhatsApp salvo");
                },
              },
            );
        }}
      >
        Salvar
      </Button>{" "}
      <Button variant="outline" size="sm" onClick={() => set(null)}>
        Cancelar
      </Button>
    </div>
  );
}
export function BellRules({ models }: { models: { id: string; name: string }[] }) {
  const { list, save } = useDirectory();
  const [selected, select] = useState<BellRule[]>([]);
  const [cats, choose] = useState<Category[]>([]);
  const [mode, change] = useState("add");
  const [daily, setDaily] = useState("");
  const [include, check] = useState(false);
  const [ok, confirm] = useState(false);
  const people = list.data ?? [];
  function update(rows: BellRule[]) {
    select(rows);
    confirm(false);
  }
  const rows = selected.map((r) => ({
    ...r,
    phone: messagingPhone(r.phone),
    categories:
      mode === "remove"
        ? r.categories.filter((k) => !cats.includes(k))
        : mode === "replace" && cats.length > 0
          ? cats
          : [...new Set([...r.categories, ...cats])],
  }));
  const invalid = rows.filter((r) => !r.phone || !validEmail(r.email));
  const ready = rows.length > 0 && !invalid.length && (cats.length > 0 || !!daily) && ok;
  const toggle = (k: Category, on: boolean) => {
    confirm(false);
    choose(on ? [...cats, k] : cats.filter((x) => x !== k));
  };
  if (list.isError)
    return (
      <Button onClick={() => list.refetch()}>Falha ao buscar contatos · Tentar novamente</Button>
    );
  if (!list.data) return <p>Buscando contatos da equipe…</p>;
  return (
    <fieldset
      disabled={save.isPending}
      className="min-w-0 border rounded-2xl bg-card p-5 space-y-4"
    >
      <h2 className="font-semibold text-lg">Alertas do sino</h2>
      <p>
        Selecione os destinatários. O WhatsApp é compartilhado com Usuários e o e-mail vem do
        cadastro. Os envios seguem os horários da fila.
      </p>
      <div className="flex gap-2 flex-wrap items-center">
        <Button
          variant="outline"
          onClick={() => update(people.map((p) => selected.find((r) => r.staff === p.staff) ?? p))}
        >
          Selecionar todos
        </Button>
        <Button variant="outline" onClick={() => update([])}>
          Limpar seleção
        </Button>
        <strong role="status">
          {rows.length} de {people.length} selecionados · {rows.length - invalid.length} com
          contatos válidos
        </strong>
      </div>
      <div className="divide-y max-h-96 overflow-auto border rounded-xl">
        {people.map((p) => {
          const r = selected.find((x) => x.staff === p.staff);
          const value = r ?? p;
          return (
            <div className="grid sm:grid-cols-2 gap-2 p-3" key={p.staff}>
              <div>
                <label className="font-semibold">
                  <input
                    type="checkbox"
                    checked={!!r}
                    onChange={(e) =>
                      update(
                        e.target.checked
                          ? [...selected, p]
                          : selected.filter((x) => x.staff !== p.staff),
                      )
                    }
                  />{" "}
                  {p.name}
                </label>
                <p className="break-all">
                  {validEmail(p.email) ? p.email : "Corrija o e-mail em Usuários"}
                </p>
                <details>
                  <summary className="cursor-pointer">
                    {p.categories.length} categorias ativas
                  </summary>
                  {p.categories.map((k) => (
                    <p key={k}>{labels[k]}</p>
                  ))}
                </details>
              </div>
              <label>
                WhatsApp com DDD
                <input
                  aria-label={"WhatsApp de " + p.name}
                  type="tel"
                  placeholder="(41) 99999-9999"
                  disabled={!r}
                  className={field}
                  value={value.phone}
                  onBlur={() => {
                    if (r && messagingPhone(r.phone))
                      update(
                        selected.map((x) =>
                          x.staff === p.staff ? { ...x, phone: messagingPhone(x.phone) } : x,
                        ),
                      );
                  }}
                  onChange={(e) =>
                    update(
                      selected.map((x) =>
                        x.staff === p.staff ? { ...x, phone: e.target.value } : x,
                      ),
                    )
                  }
                />
                {!messagingPhone(value.phone) && (
                  <span className="text-destructive">
                    {value.phone ? "Número inválido" : "WhatsApp pendente"}
                  </span>
                )}
              </label>
            </div>
          );
        })}
      </div>
      <label className="block">
        Como aplicar as categorias
        <select
          className={field}
          value={mode}
          onChange={(e) => {
            change(e.target.value);
            check(false);
            confirm(false);
            setDaily("");
          }}
        >
          <option value="add">Adicionar e manter as atuais</option>
          <option value="remove">Remover apenas as marcadas</option>
          <option value="replace">Substituir pelas marcadas</option>
        </select>
      </label>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            choose(keys);
            confirm(false);
          }}
        >
          Todas as categorias
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            choose([]);
            confirm(false);
          }}
        >
          Limpar categorias
        </Button>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        {keys.map((k) => (
          <label key={k} className="p-3 border rounded-lg">
            <input
              type="checkbox"
              checked={cats.includes(k)}
              onChange={(e) => toggle(k, e.target.checked)}
            />{" "}
            {labels[k]}
          </label>
        ))}
      </div>
      <p className="text-muted-foreground">
        O lembrete de mensalidade é privado. Cinco minutos após a inclusão, só quem cadastrou o
        veículo recebe o aviso. A equipe inscrita em linhas acompanha cancelamentos e reativações.
      </p>
      {mode !== "remove" && (
        <>
          {models.length === 0 && (
            <p>Para habilitar o resumo diário, ative um modelo de equipe em Modelos.</p>
          )}
          {models.length > 0 && (
            <label className="block">
              Resumo diário de pendências
              <select
                value={daily}
                className={field}
                onChange={(e) => {
                  setDaily(e.target.value);
                  confirm(false);
                }}
              >
                <option value="">Manter resumos atuais</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    Ativar · {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                check(e.target.checked);
                confirm(false);
              }}
            />{" "}
            Incluir pendências já abertas nas categorias novas
          </label>
        </>
      )}
      {invalid.length > 0 && (
        <p className="text-destructive">
          Complete os contatos ou desmarque {invalid.map((r) => r.name).join(", ")}.
        </p>
      )}
      <label className="block">
        <input type="checkbox" checked={ok} onChange={(e) => confirm(e.target.checked)} /> Confirmei
        os contatos e a autorização para WhatsApp e e-mail.
      </label>
      <Button
        disabled={!ready}
        onClick={async () => {
          if (
            await decide(
              "Salvar alertas para " + rows.length + " pessoa(s)?",
              rows
                .map((r) => r.name + " · " + r.categories.length + " categorias após salvar")
                .join(" / ") +
                (daily ? " · Ativar resumo diário" : "") +
                (mode !== "add" ? " · Alertas removidos podem ter pendências canceladas." : ""),
            )
          )
            save.mutate(
              { rows, include, daily: daily || null },
              {
                onSuccess: () => {
                  toast.success("Alertas salvos para " + rows.length + " pessoa(s)");
                  update([]);
                  choose([]);
                  change("add");
                  setDaily("");
                  check(false);
                },
              },
            );
        }}
      >
        Salvar alertas ({rows.length})
      </Button>
    </fieldset>
  );
}
function validEmail(value: string) {
  return /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(value);
}
