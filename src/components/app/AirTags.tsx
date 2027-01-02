import {decide} from "@/lib/decision";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Tag as Icon } from "lucide-react";
import { toast } from "sonner";
import { tagsFn, saveTagFn } from "@/lib/api/airtags.functions";
import { customersFn } from "@/lib/api/customers.functions";
import { summary, states, type Tag } from "@/lib/airtags";
import { periods, nextDue, type Period } from "@/lib/service-plan";
import { todayBR } from "@/lib/chip-rules";
import { formatMoney, parseMoney, moneyToInput } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogTitle,
  DialogHeader,
  DialogContent,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

type Client = { id: string; name: string; active: boolean };
type Mode =
  | "create"
  | "edit"
  | "link"
  | "transfer"
  | "unlink"
  | "inativa"
  | "cancelada"
  | "descartada"
  | "excluida";
const labels = {
  create: "Cadastrar AirTag",
  edit: "Editar AirTag",
  link: "Vincular",
  transfer: "Transferir",
  unlink: "Desvincular",
  inativa: "Inativar",
  cancelada: "Cancelar plano",
  descartada: "Descartar",
  excluida: "Excluir",
};
const field = "w-full rounded-lg border bg-background p-2 text-sm";
export function useTags() {
  const list = useServerFn(tagsFn);
  return useQuery({ queryKey: ["airtags"], queryFn: () => list(), refetchInterval: 60000 });
}
function Stats({ tags }: { tags: Tag[] }) {
  const month = todayBR().slice(0, 7);
  const s = summary(tags, month);
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {[
        ["Ativas", s.active],
        ["Inativas", s.inactive],
        ["Canceladas", s.cancelled],
        ["Previsão · " + month.split("-").reverse().join("/"), formatMoney(s.forecast)],
      ].map(([label, value]) => (
        <div key={label} className="rounded-xl border bg-card p-3">
          <div className="text-xs text-muted-foreground">{label}</div>
          <strong className="text-lg">{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function TagDashboard({q}: {q: ReturnType<typeof useTags>}) {
  return (
    <section className="space-y-2">
      <Link className="inline-flex items-center gap-2 font-semibold text-primary" to="/airtags">
        <Icon size={16} />
        AirTags · Gerenciar →
      </Link>
      {q.data ? (
        <Stats tags={q.data} />
      ) : q.isError ? (
        "Não foi possível consultar AirTags."
      ) : (
        "Carregando…"
      )}
    </section>
  );
}
export function AirTags({ client, review = false }: { client?: Client; review?: boolean }) {
  const q = useTags();
  const [term, search] = useState("");
  const [state, filter] = useState("");
  const [dialog, open] = useState<{ mode: Mode; tag?: Tag }>();
  const tags = q.data ?? [];
  const rows = tags.filter((t) =>
    client
      ? t.customer_id === client.id
      : (!state || t.status === state) &&
        [t.name, t.serial, t.customer].join(" ").toLowerCase().includes(term.trim().toLowerCase()),
  );
  if (review && q.data && !rows.length) return null;
  return (
    <section className="space-y-3 border-t pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Icon size={18} />
          AirTags {client && "(" + rows.length + ")"}
        </h2>
        {!review && client?.active !== false && (
          <div className="flex flex-wrap gap-2">
            {client && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => open({ mode: "link" })}
              >
                Vincular AirTag
              </Button>
            )}
            <Button type="button" size="sm" onClick={() => open({ mode: "create" })}>
              <Plus />
              Nova AirTag
            </Button>
          </div>
        )}
      </div>
      {q.isError ? (
        <Button type="button" variant="outline" onClick={() => q.refetch()}>
          Falha ao consultar AirTags · Tentar novamente
        </Button>
      ) : q.isPending ? (
        "Carregando…"
      ) : (
        <>
          {review && (
            <p className="text-destructive">
              Transfira, cancele ou inative cada AirTag antes de inativar o cliente.
            </p>
          )}
          {!client && (
            <>
              <Stats tags={tags} />
              <div className="flex gap-2">
                <Input
                  aria-label="Buscar AirTag"
                  placeholder="Nome, ID ou cliente"
                  value={term}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Situação"
                  className={field + " max-w-36"}
                  value={state}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">Todas</option>
                  {Object.entries(states).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {!rows.length && (
            <p className="text-muted-foreground">
              {client ? "Nenhuma AirTag vinculada." : "Nenhuma AirTag encontrada."}
            </p>
          )}
          {rows.map((t) => {
            const active = t.status === "ativa";
            const actions: Mode[] = review
              ? ["unlink"]
              : active
                ? ["edit", "transfer", "unlink", "cancelada"]
                : t.status === "descartada"
                  ? []
                  : ["link", "edit", "descartada", "excluida"];
            return (
              <article
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
              >
                <div className="min-w-0 break-all">
                  <strong>{t.name}</strong> · <span className="font-mono">{t.serial}</span>
                  <p
                    className={active ? "font-semibold text-emerald-700" : "text-muted-foreground"}
                  >
                    {states[t.status]} · {active ? t.customer : "Sem cobrança"}
                  </p>
                </div>
                <div>
                  {t.plan_cents && (
                    <p>
                      {periods[t.plan_months]} · {formatMoney(t.plan_cents)}
                    </p>
                  )}
                  {active && t.plan_due && (
                    <small>
                      Próximo vencimento{" "}
                      {nextDue(t.plan_due, t.plan_months, todayBR()).split("-").reverse().join("/")}
                    </small>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {actions.map((mode) => (
                    <Button
                      type="button"
                      variant={mode === "link" ? "default" : "outline"}
                      size="sm"
                      key={mode}
                      onClick={() => open({ mode, tag: t })}
                    >
                      {labels[mode]}
                    </Button>
                  ))}
                </div>
              </article>
            );
          })}
        </>
      )}
      {dialog && <Editor {...dialog} client={client} tags={tags} close={() => open(undefined)} />}
    </section>
  );
}
export function TagAlerts({client}:{client:Client}){
 const q=useTags();
 const [selected,pick]=useState<Tag>();
 if(!q.data)return <p>{q.isError?"Falha ao consultar AirTags":"Consultando AirTags…"}</p>;
 return <>{q.data.filter(t=>t.customer_id===client.id && t.status==="ativa" && !t.plan_cents).map(t=><button key={t.id} className="block underline" onClick={()=>pick(t)}>{t.name} · {t.serial} · Clique aqui para informar o valor da AirTag</button>)}
 {selected&&<Editor mode="edit" tag={selected} client={client} tags={q.data} close={()=>pick(undefined)} focusAmount/>}</>
}
function Editor({
  focusAmount,
  mode,
  tag,
  client,
  tags,
  close,
}: {
  focusAmount?:boolean;
  mode: Mode;
  tag?: Tag;
  client: Client | undefined;
  tags: Tag[];
  close: () => void;
}) {
  const [choice, setChoice] = useState<Mode>(mode);
  const [id, pick] = useState("");
  const [find, setFind] = useState("");
  const [name, setName] = useState(tag?.name ?? "");
  const [serial, setSerial] = useState(tag?.serial ?? "");
  const [amount, price] = useState(moneyToInput(tag?.plan_cents));
  const [months, period] = useState<Period>(tag?.plan_months ?? 1);
  const [due, date] = useState(tag?.plan_due ?? todayBR());
  const [keep, same] = useState(true);
  const [bind, setBind] = useState(!!client || mode === "link");
  const [q, search] = useState("");
  const [page, go] = useState(0);
  const [customer, select] = useState("");
  const t = tag ?? tags.find((a) => a.id === id);
  const transfer = choice === "transfer";
  const plan = ["create", "edit", "link", "transfer"].includes(choice);
  const choose = transfer || (!client && bind && choice !== "edit");
  const destination = choose
    ? customer
    : choice === "edit"
      ? t?.customer_id
      : bind
        ? client?.id
        : null;
  const list = useServerFn(customersFn);
  const options = useQuery({
    queryKey: ["customer-options", q.trim(), page],
    enabled: choose,
    queryFn: () => list({ data: { q: q.trim(), status: "ativos", page } }),
  });
  const save = useServerFn(saveTagFn);
  const qc = useQueryClient();
  const cents = parseMoney(amount);
  const valid =
    typeof cents === "number" &&
    cents > 0 &&
    cents <= 2147483647 &&
    /^\d+(?:[.,]\d{1,2})?$/.test(amount.trim());
  const identity = choice === "create" || choice === "edit";
  const blocked =
    choice === "unlink" ||
    (!t && choice !== "create") ||
    (identity && (!name.trim() || !serial.trim())) ||
    (plan &&
      ((choose && !customer) || ((destination || amount) && !valid) || (destination && !due)));
  const m = useMutation({
    mutationFn: async () => {
      if (blocked) return;
      const result = await save({
        data: {
          op: choice,
          id: t?.id,
          revision: t?.revision,
          name: name.trim(),
          serial: serial.trim(),
          customer_id: destination || null,
          plan_months: months,
          plan_cents: typeof cents === "number" ? cents : null,
          plan_due: destination ? due : null,
          keep: transfer && keep,
        },
      });
      if (result.error) throw Error(result.error);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["airtags"] });
      void qc.invalidateQueries({queryKey:["customers"]});
      void qc.invalidateQueries({queryKey:["clientes-resumo"]});
      void qc.invalidateQueries({queryKey:["customer-details"]});
      void qc.invalidateQueries({queryKey:["dashboard-indicadores"]});
      void qc.invalidateQueries({queryKey:["auditoria"]});
      toast.success("AirTag atualizada.");
      close();
    },
    onError: () => qc.invalidateQueries({ queryKey: ["airtags"] }),
  });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !m.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto text-sm" onOpenAutoFocus={e=>{
 if(focusAmount && e.target instanceof HTMLElement){const input=e.target.querySelector<HTMLInputElement>("#tag-amount");if(input){e.preventDefault();input.focus();input.scrollIntoView?.({block:"center"})}}
}}>
        <DialogHeader>
          <DialogTitle>{labels[mode]}</DialogTitle>
          <DialogDescription>
            {tag
              ? [tag.name, tag.serial, tag.customer].filter(Boolean).join(" · ")
              : (client?.name ?? "Cadastro independente de chips.")}
          </DialogDescription>
        </DialogHeader>
        {mode === "unlink" && (
          <label>
            O que fazer com esta AirTag?
            <select
              className={field}
              value={choice}
              onChange={(e) => setChoice(e.target.value as Mode)}
            >
              <option value="unlink">Selecione o destino</option>
              <option value="transfer">Transferir para outro cliente</option>
              <option value="cancelada">Cancelar plano</option>
              <option value="inativa">Inativar</option>
            </select>
          </label>
        )}
        {mode === "link" && !tag && (
          <>
            <Input
              placeholder="Buscar por nome ou ID"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            <select
              className={field}
              aria-label="AirTag disponível"
              value={id}
              onChange={(e) => {
                pick(e.target.value);
                const a = tags.find((t) => t.id === e.target.value);
                price(moneyToInput(a?.plan_cents));
                period(a?.plan_months ?? 1);
              }}
            >
              <option value="">Selecione uma AirTag disponível</option>
              {tags
                .filter(
                  (a) =>
                    ["inativa", "cancelada"].includes(a.status) &&
                    (a.id === id ||
                      (a.name + " " + a.serial).toLowerCase().includes(find.toLowerCase())),
                )
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.serial}
                  </option>
                ))}
            </select>
          </>
        )}
        {identity && (
          <>
            <label>
              Nome da AirTag *
              <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              ID da AirTag *
              <Input maxLength={100} value={serial} onChange={(e) => setSerial(e.target.value)} />
            </label>
          </>
        )}
        {mode === "create" && !client && (
          <label>
            <input type="checkbox" checked={bind} onChange={(e) => setBind(e.target.checked)} />{" "}
            Vincular a um cliente agora
          </label>
        )}
        {choose && (
          <>
            <Input
              aria-label="Buscar cliente"
              placeholder="Buscar cliente ativo por nome ou documento"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                go(0);
                select("");
              }}
            />
            <select
              className={field}
              aria-label="Cliente de destino"
              value={customer}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">
                {options.isError ? "Falha ao buscar clientes" : "Selecione o cliente"}
              </option>
              {options.data?.rows
                .filter((c) => c.id !== t?.customer_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.document}
                  </option>
                ))}
            </select>
            <div className="flex justify-between">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => {
                  go(page - 1);
                  select("");
                }}
              >
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!options.data || (page + 1) * options.data.pageSize >= options.data.total}
                onClick={() => {
                  go(page + 1);
                  select("");
                }}
              >
                Próxima
              </Button>
            </div>
          </>
        )}
        {transfer && (
          <label>
            Manter o mesmo valor e período?
            <select
              className={field}
              value={keep ? "yes" : "no"}
              onChange={(e) => {
                same(e.target.value === "yes");
                price(moneyToInput(t?.plan_cents));
                period(t?.plan_months ?? 1);
              }}
            >
              <option value="yes">Sim, manter</option>
              <option value="no">Não, alterar</option>
            </select>
          </label>
        )}
        {plan && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label>
                Periodicidade
                <select
                  disabled={transfer && keep}
                  className={field}
                  value={months}
                  onChange={(e) => period(Number(e.target.value) as Period)}
                >
                  {Object.entries(periods).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Valor do período (R$)
                <Input
                  disabled={transfer && keep}
                  inputMode="decimal"
                  placeholder="0,00"
                  id="tag-amount" className={focusAmount?"ring-2 ring-amber-500":""}
                  value={amount}
                  onChange={(e) => price(e.target.value)}
                />
              </label>
            </div>
            {(destination || choose) && (
              <label>
                Primeiro vencimento *
                <Input type="date" value={due} onChange={(e) => date(e.target.value)} />
              </label>
            )}
            {(amount || destination || choose) && !valid && (
              <p className="text-destructive">
                Informe um valor maior que zero com até duas casas decimais.
              </p>
            )}
          </>
        )}
        {(choice === "cancelada" || choice === "inativa") && (
          <p>O vínculo será removido e o valor sairá da previsão de receita.</p>
        )}
        {choice === "descartada" && (
          <p>O descarte é definitivo. Esta AirTag não poderá ser vinculada novamente.</p>
        )}
        {choice === "excluida" && (
          <p>Remover o cadastro da lista? O histórico ficará na auditoria.</p>
        )}
        {m.error && <p role="alert">{m.error.message}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={m.isPending} onClick={close}>
            Voltar
          </Button>
          <Button type="button" disabled={!!blocked || m.isPending} onClick={async () => {
              if(choice!=="edit" && (destination || choice!=="create")){
                const who=choose?options.data?.rows.find(c=>c.id===destination)?.name:client?.name;
                const identity=(t?.name||name)+" · "+(t?.serial||serial);
                const action=transfer?"Transferir":choice==="create"||choice==="link"?"Vincular":labels[choice];
                if(destination&&!who){toast.error("Selecione novamente o cliente.");return;}
                if(!await decide(action+" "+identity+(destination?" para "+who:"")+"?",
                  destination?"Confira o cliente e o plano antes de confirmar.":choice==="inativa"||choice==="cancelada"?"O vínculo será encerrado e a receita sairá da previsão.":"Esta ação é definitiva.")) return;
              }
              m.mutate()
            }}>
            {choice === "edit" ? "Salvar alterações" : labels[choice]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
