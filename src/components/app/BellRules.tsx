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
const empty: BellRule = { staff: "", categories: [], phone: "", revision: 0 };
export function BellRules({
  people,
}: {
  people: { id: string; name: string; email?: string | null | undefined }[];
}) {
  const call = useServerFn(bellFn),
    cache = useQueryClient();
  const list = useQuery({ queryKey: ["msg-bell"], queryFn: () => call({ data: { op: "list" } }) });
  const [rule, set] = useState(empty),
    [include, check] = useState(false),
    [ok, consent] = useState(false);
  const save = useMutation({
    mutationFn: (r: BellRule) => call({ data: { ...r, op: "save", include, consent: true } }),
    retry: false,
    onSuccess: (data) => {
      cache.setQueryData(["msg-bell"], data);
      set(empty);
      check(false);
      consent(false);
      void cache.invalidateQueries({ queryKey: ["cron-wa"] });
    },
  });
  const staff = people.find((x) => x.id === rule.staff);
  function edit(r: BellRule) {
    set(r);
    check(false);
    consent(false);
    save.reset();
  }
  const phone = messagingPhone(rule.phone);
  return (
    <div className="border rounded-2xl bg-card p-5 space-y-4">
      <h2 className="text-lg font-semibold">Alertas do sino</h2>
      {list.data && (
        <div className="rounded-lg bg-muted p-3">
          <strong>Conferência individual de mensalidades</strong>
          <p>
            Cinco minutos após a inclusão, quem cadastrou recebe um aviso privado no painel e nos
            dispositivos com push ativo. Marque Conferir mensalidade para incluir WhatsApp e e-mail,
            seguindo a fila.
          </p>
          <p>
            Sem inscrição para mensalidades:{" "}
            {people
              .filter(
                (p) =>
                  !list.data.some((r) => r.staff === p.id && r.categories.includes("mensalidade")),
              )
              .map((p) => p.name)
              .join(", ") || "ninguém"}
          </p>
        </div>
      )}
      {list.data && (
        <div className="rounded-lg bg-muted p-3">
          <strong>Avisos de linhas para toda a equipe</strong>
          <p>
            Todos os inscritos recebem os mesmos avisos de novas operações. Confirme o WhatsApp de
            cada colaborador e mantenha a opção Equipe marcada.
          </p>
          <p>
            Faltam configurar:{" "}
            {people
              .filter(
                (p) => !list.data.some((r) => r.staff === p.id && r.categories.includes("linhas")),
              )
              .map((p) => p.name)
              .join(", ") || "ninguém"}
          </p>
        </div>
      )}
      <p>
        Escolha quem recebe os avisos do sistema pelo WhatsApp e pelo e-mail cadastrado. As
        notificações usam os horários da fila. Pendências resolvidas antes do envio são descartadas.
      </p>
      <fieldset className="space-y-3" disabled={!list.data || save.isPending}>
        <div className="grid md:grid-cols-2 gap-3">
          <label>
            Colaborador
            <select
              className={field}
              value={rule.staff}
              onChange={(e) =>
                edit(
                  list.data?.find((x) => x.staff === e.target.value) ?? {
                    ...empty,
                    categories: ["linhas", "mensalidade"],
                    staff: e.target.value,
                  },
                )
              }
            >
              <option value="">Selecione o colaborador</option>
              {people.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.email || "Sem e-mail"}
                </option>
              ))}
            </select>
          </label>
          <label>
            WhatsApp com DDD
            <input
              type="tel"
              className={field}
              value={rule.phone}
              onBlur={() => {
                if (phone) set({ ...rule, phone });
              }}
              onChange={(e) => {
                set({ ...rule, phone: e.target.value.replace(/\D/g, "") });
                consent(false);
              }}
            />
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
          {(Object.keys(labels) as BellRule["categories"]).map((k) => (
            <label key={k} className="p-3 border rounded-lg">
              <input
                type="checkbox"
                checked={rule.categories.includes(k)}
                onChange={(e) => {
                  consent(false);
                  set({
                    ...rule,
                    categories: e.target.checked
                      ? [...rule.categories, k]
                      : rule.categories.filter((v) => v !== k),
                  });
                }}
              />{" "}
              {labels[k]}
            </label>
          ))}
        </div>
        <label className="block">
          <input type="checkbox" checked={include} onChange={(e) => check(e.target.checked)} />{" "}
          Incluir pendências já abertas nas categorias novas
        </label>
        <label className="block">
          <input type="checkbox" checked={ok} onChange={(e) => consent(e.target.checked)} />{" "}
          Confirmei o telefone do colaborador e a autorização para receber os alertas.
        </label>
        <Button
          disabled={
            !staff?.email || !rule.categories.length || !ok || !/^55[1-9]\d{9,10}$/.test(phone)
          }
          onClick={async () => {
            if (
              await decide(
                "Salvar alertas do sino?",
                staff?.name +
                  " · +" +
                  phone +
                  " · " +
                  (include ? "Inclui pendências atuais" : "Somente novos avisos"),
              )
            )
              save.mutate({ ...rule, phone });
          }}
        >
          Salvar alertas
        </Button>
      </fieldset>
      <p role="status">
        {save.error?.message ||
          list.error?.message ||
          (save.isSuccess ? "Inscrição atualizada." : "")}
      </p>
      {list.data
        ?.filter((r) => r.categories.length)
        .map((r) => (
          <div className="border-t pt-3 space-y-2" key={r.staff}>
            <strong>
              {people.find((x) => x.id === r.staff)?.name || "Cadastro inativo"} · +{r.phone}
            </strong>
            <p>{r.categories.map((x) => labels[x]).join(" · ")}</p>
            <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => edit(r)}>
              Editar
            </Button>{" "}
            <Button
              size="sm"
              variant="outline"
              disabled={save.isPending}
              onClick={async () => {
                if (
                  await decide(
                    "Desativar alertas do sino?",
                    "Cancela os alertas pendentes desta inscrição.",
                  )
                )
                  save.mutate({ ...r, categories: [] });
              }}
            >
              Desativar
            </Button>
          </div>
        ))}
    </div>
  );
}
