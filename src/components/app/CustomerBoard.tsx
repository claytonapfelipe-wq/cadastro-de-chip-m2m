import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownAZ,
  ArrowUpZA,
  CarFront,
  CardSim,
  RadioTower,
  Tag,
  History,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  TriangleAlert,
  SlidersHorizontal,
  Pencil,
  Ellipsis,
  Plus,
  ListFilter,
  Search,
} from "lucide-react";
import type { Customer, customerFilter } from "@/lib/customer-rules";
import { nextDue, periods, type Period } from "@/lib/service-plan";
import { todayBR } from "@/lib/chip-rules";
import { formatMoney as money } from "@/lib/money";
import { formatDateTimeBR } from "@/lib/datetime";
import { customerDetailsFn } from "@/lib/api/customers.functions";
import { CustomerLines } from "./CustomerLines";
import { CustomerPortfolio } from "./CustomerPortfolio";
import { CustomerEmail } from "./CustomerEmail";
import { LineAlerts } from "./LineAlerts";
import { AirTags, TagAlerts } from "./AirTags";
import { OperationalTimeline } from "./OperationalTimeline";
import { ListSearch } from "./ListSearch";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import "./customer-board.css";

type Filter = ReturnType<typeof customerFilter.parse>;
type Props = {
  rows: Customer[];
  total: number;
  filter: Filter;
  patch: (v: Partial<Filter>) => Promise<void>;
  create: () => void;
  edit: (c: Customer) => void;
  change: (c: Customer) => void;
  refresh: () => void;
  issues: (c: Customer) => ReactNode;
};
const tabs = ["Veículos e chips", "AirTags", "Planos e valores", "Histórico"];
const statuses = {
  todos: "Todos os clientes",
  ativos: "Habilitados",
  inativos: "Desativados",
  carteira: "Com serviço ativo",
  conferencia: "Em conferência",
  modalidade: "Compra ou locação pendente",
};
export function boardSummary(c: Customer) {
  const s = c.summary,
    cycles = c.cycles ?? [],
    mixed = cycles.length > 1;
  const missing = (s?.missing ?? 0) + (s?.tagMissing ?? 0);
  const date = c.dates
    ?.map(([due, m]) => nextDue(due, m, todayBR()))
    .filter(Boolean)
    .sort()[0];
  return {
    plan: mixed
      ? "Planos mistos"
      : (periods[cycles[0] as Period] ?? (s?.ownLines ? "Plataforma" : "Sem plano")),
    value: mixed
      ? "Por serviço"
      : missing
        ? "A conferir"
        : c.cycle_total == null
          ? "—"
          : money(c.cycle_total),
    monthly: missing ? "A conferir" : cycles.length ? money(s?.monthly) : "—",
    due: date?.split("-").reverse().join("/") ?? "—",
    counts: [c.vehicles ?? 0, (s?.lines ?? 0) + (s?.ownLines ?? 0), c.devices ?? 0, s?.tags ?? 0],
    alert: [
      missing && missing + " sem preço",
      s?.review && s.review + " abaixo da tabela",
      c.pending_modes &&
        c.pending_modes +
          (c.pending_modes === 1
            ? " rastreador sem definição de compra ou locação"
            : " rastreadores sem definição de compra ou locação"),
      !c.active && !!c.live_lines && "Linha ativa em cadastro inativo",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
function Avatar({ name }: { name: string }) {
  return (
    <span className="cb-avatar">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => n.charAt(0))
        .join("")
        .toUpperCase()}
    </span>
  );
}
function Stats({ counts, small = false }: { counts: number[]; small?: boolean }) {
  return (
    <div className={small ? "cb-mini" : "cb-stats"}>
      {[CarFront, CardSim, RadioTower, Tag].map((Icon, i) => (
        <div key={i}>
          <span>
            <Icon size={small ? 15 : 21} />
          </span>
          <b>{counts[i]}</b>
          <small>{["Veículos", "Chips", small ? "Rastr." : "Rastreadores", "AirTags"][i]}</small>
        </div>
      ))}
    </div>
  );
}
export function CustomerBoard(props: Props) {
  const { filter: f, patch, rows, total } = props;
  const [id, pick] = useState("");
  const client = rows.find((c) => c.id === id) ?? rows[0];
  const [mobile, show] = useState(false);
  const select = (v: Partial<Filter>) => {
    pick("");
    show(false);
    return patch(v);
  };
  return (
    <>
      <div className="cb-toolbar">
        <div className="flex items-center gap-3 mr-auto">
          <h1 className="text-3xl font-bold tracking-tight">Clientes</h1>
          <span className="cb-chip">{total} cadastros</span>
        </div>
        <div className="relative cb-search">
          <Search size={17} className="absolute top-3 left-3 text-muted-foreground" />
          <ListSearch
            className="pl-10 h-10 bg-card"
            value={f.q}
            maxLength={100}
            placeholder="Buscar nome, placa ou linha"
            aria-label="Buscar clientes"
            onSearch={(q) => select({ q })}
          />
        </div>
        <div className="cb-picker">
          <span aria-hidden="true">
            {
              { ...periods, all: "Planos", mixed: "Planos mistos", none: "Sem plano" }[
                f.cycle ?? "all"
              ]
            }
          </span>
          <ChevronDown size={16} />
          <select
            aria-label="Planos"
            value={f.cycle ?? "all"}
            onChange={(e) => select({ cycle: e.target.value as Filter["cycle"] })}
          >
            <option value="all">Planos</option>
            {Object.entries(periods).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
            <option value="mixed">Planos mistos</option>
            <option value="none">Sem plano</option>
          </select>
        </div>
        <Button
          variant={f.alerts === "1" ? "default" : "outline"}
          aria-pressed={f.alerts === "1"}
          onClick={() => select({ alerts: f.alerts === "1" ? "0" : "1" })}
        >
          <ListFilter />
          Com alertas
        </Button>
        <Button onClick={props.create}>
          <Plus />
          Novo cliente
        </Button>
      </div>
      <div className={"cb-layout " + (mobile && client ? "cb-mobile-open" : "")}>
        <aside className="cb-list">
          <div className="cb-between px-4 py-2">
            <div className="cb-picker font-semibold">
              <span aria-hidden="true">{statuses[f.status]}</span>
              <ChevronDown size={16} />
              <select
                className="font-semibold bg-card"
                aria-label="Situação dos clientes"
                value={f.status}
                onChange={(e) => select({ status: e.target.value as Filter["status"] })}
              >
                {Object.entries(statuses).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Ordenação">
                  {f.sort === "nome_desc" ? <ArrowUpZA /> : <ArrowDownAZ />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {(["nome", "nome_desc", "atualizado"] as const).map((sort, j) => (
                  <DropdownMenuItem key={sort} onSelect={() => select({ sort })}>
                    {["Nome crescente", "Nome decrescente", "Atualização recente"][j]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {rows.map((c) => {
            const s = boardSummary(c);
            return (
              <button
                className="cb-person"
                key={c.id}
                aria-pressed={client?.id === c.id}
                onClick={() => {
                  pick(c.id);
                  show(true);
                }}
              >
                <span className="cb-between">
                  <span className="flex items-center gap-3 min-w-0">
                    <Avatar name={c.name} />
                    <b className="truncate" title={c.name}>
                      {c.name}
                    </b>
                  </span>
                  {c.flags ? (
                    <span className="cb-chip cb-orange">
                      <TriangleAlert />
                      {c.flags} {c.flags === 1 ? "alerta" : "alertas"}
                    </span>
                  ) : c.active && c.has_service ? (
                    <span className="cb-chip cb-ok">
                      <Check />
                      Em dia
                    </span>
                  ) : (
                    <span className="cb-chip">{c.active ? "Sem serviço" : "Inativo"}</span>
                  )}
                </span>
                <Stats counts={s.counts} small />
                <span className="cb-between">
                  <span className="cb-chip cb-purple">{s.plan}</span>
                  <b>
                    {s.value}
                    {c.cycles?.length === 1 && c.cycle_total != null ? " / ciclo" : ""}
                  </b>
                </span>
                <span className="block text-sm mt-1 text-muted-foreground">
                  {s.monthly} por mês · {s.due === "—" ? "Sem vencimento" : "Vence em " + s.due}
                </span>
              </button>
            );
          })}
          {!client && (
            <div className="p-5">
              Nenhum cliente encontrado.{" "}
              <Button
                variant="link"
                onClick={() => select({ q: "", cycle: "all", alerts: "0", status: "todos" })}
              >
                Limpar filtros
              </Button>
            </div>
          )}
          <div className="cb-between border-t px-4 py-2">
            <span>
              {rows.length ? f.page * 4 + 1 : 0}–{f.page * 4 + rows.length} de {total}
            </span>
            <div>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Anterior"
                disabled={!f.page}
                onClick={() => select({ page: f.page - 1 })}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Próxima"
                disabled={(f.page + 1) * 4 >= total}
                onClick={() => select({ page: f.page + 1 })}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </aside>
        {client && (
          <article className="cb-record" key={client.id}>
            <button className="cb-back" onClick={() => show(false)}>
              <ChevronLeft />
              Todos os clientes
            </button>
            <RecordPanel {...props} c={client} />
          </article>
        )}
      </div>
    </>
  );
}
function RecordPanel({ c, edit, issues, change, refresh }: Props & { c: Customer }) {
  const [destination, go] = useState<{ id: string; page: number }>();
  const [tab, set] = useState(0),
    [review, inspect] = useState(false);
  const s = boardSummary(c),
    last = c.summary?.latest;
  return (
    <>
      <div className="cb-between flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={c.name} />
          <div className="min-w-0">
            <div className="flex gap-2 items-center flex-wrap">
              <h2 className="text-2xl font-bold tracking-tight break-words max-w-full">{c.name}</h2>
              <span className={"cb-chip " + (c.active ? "cb-ok" : "")}>
                {c.active ? "Ativo" : "Inativo"}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="break-all">{c.email}</span>
              <CustomerEmail email={c.email} buttonOnly />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => edit(c)}>
            <Pencil />
            Editar cliente
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" aria-label="Mais ações">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => inspect(!review)}>
                Conferir cadastro
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => change(c)}>
                {c.active ? "Inativar" : "Reativar"} cliente
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="cb-plan">
        {["Plano", "Valor do ciclo", "Equiv. mensal", "Vencimento"].map((k, j) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{[s.plan, s.value, s.monthly, s.due][j]}</strong>
          </div>
        ))}
        <Button variant="outline" onClick={() => set(2)}>
          <SlidersHorizontal />
          Ajustar plano
        </Button>
      </div>
      <Stats counts={s.counts} />
      {s.alert && (
        <div className="cb-warn space-y-2">
          <div className="flex gap-2 items-center">
            <TriangleAlert size={20} />
            <b>Revisar</b> · {s.alert}
          </div>
          {!!(
            c.pending_modes ||
            c.summary?.review ||
            c.summary?.missing ||
            (!c.active && c.live_lines)
          ) && (
            <LineAlerts
              view={(id, page) => {
                go({ id, page });
                set(0);
              }}
              customer={c}
              refresh={refresh}
            />
          )}
          {!!c.summary?.tagMissing && <TagAlerts client={c} />}
        </div>
      )}
      {review && (
        <div className="p-3 border rounded-xl text-sm">
          <div className="cb-between">
            <span>
              {c.document} · {c.phone}
            </span>
            <Button variant="ghost" onClick={() => inspect(false)}>
              Fechar
            </Button>
          </div>
          {issues(c)}
        </div>
      )}
      <div className="cb-tabs">
        {tabs.map((t, i) => (
          <button key={t} aria-pressed={tab === i} onClick={() => set(i)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <CustomerLines destination={destination} compact customer={c} onSaved={refresh} />
          <div className="cb-between">
            <span className="flex items-center gap-2">
              <Tag size={17} />
              {s.counts[3]} {s.counts[3] === 1 ? "AirTag vinculada" : "AirTags vinculadas"}
            </span>
            <Button variant="link" onClick={() => set(1)}>
              <ChevronRight />
              Ver detalhes
            </Button>
          </div>
        </>
      )}
      {tab === 1 && <AirTags client={c} />}
      {tab === 2 && <CustomerPortfolio expanded id={c.id} name={c.name} />}
      {tab === 3 && <Timeline id={c.id} />}
      {last && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <History size={16} />
          Atualizado em {formatDateTimeBR(last.at)} por {last.actor}
        </div>
      )}
    </>
  );
}
function Timeline({ id }: { id: string }) {
  const [page, set] = useState(0);
  const q = useQuery({
    queryKey: ["customer-details", id, page],
    queryFn: () => customerDetailsFn({ data: { id, page } }),
  });
  if (!q.data) return <p>{q.isError ? "Histórico indisponível" : "Carregando…"}</p>;
  return (
    <>
      <OperationalTimeline entries={q.data.history} />
      <div className="cb-between">
        <Button variant="outline" disabled={!page} onClick={() => set(page - 1)}>
          Anterior
        </Button>
        Página {page + 1}
        <Button
          variant="outline"
          disabled={(page + 1) * 25 >= q.data.totalHistory}
          onClick={() => set(page + 1)}
        >
          Próxima
        </Button>
      </div>
    </>
  );
}
