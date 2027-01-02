import { LineAlerts } from "@/components/app/LineAlerts";
import "@/components/app/customer-board.css";
import { CardSim, Copy, TriangleAlert } from "lucide-react";
import { fleet, type Model } from "@/lib/use-fleet";
import { periods } from "@/lib/service-plan";
import { chipIssues } from "@/lib/quality";
import { useBlocker } from "@tanstack/react-router";
import { toast } from "sonner";
import { priceReview } from "@/lib/customer-summary";
import { CustomerEmail } from "@/components/app/CustomerEmail";
import { QualityReview } from "@/components/app/QualityReview";
import { ChipIssues } from "@/components/app/ChipIssues";
import type { ChipField } from "@/lib/quality";
import { ChipCustomerDetails, StockAssignment } from "@/components/app/CustomerDialogs";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { ImportedChipList } from "@/components/app/ImportedChipList";
import { ExportDialog } from "@/components/app/ExportDialog";
import { Link, createFileRoute, redirect, type SearchSchemaInput } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, useEffect, useRef, useCallback } from "react";
import {
  AlertTriangle,
  Cpu,
  History,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { listChipsFn, chipOptionsFn } from "@/lib/api/chips.functions";
import { ChipsOverview } from "@/components/app/ChipsOverview";
import {
  ChipFormDialog,
  ChipActionDialog,
  ChipHistoryDialog,
  ChipDiscardDialog,
  ChipRevertDialog,
} from "@/components/app/ChipDialogs";
import {
  CHIP_LABELS,
  CHIP_ACTIONS,
  CHIP_STATUS,
  ACTION_LABELS,
  chipFilterSchema,
  allowedActions,
  canExecuteChipAction,
  deadlineState,
  formatLocalDate,
  type ChipFilter,
  type ChipRow,
  type ChipAction,
} from "@/lib/chip-rules";
import { can } from "@/lib/user-rules";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { plural } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { ListSearch } from "@/components/app/ListSearch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const chipsQuery = (filter: ChipFilter) =>
  queryOptions({
    queryKey: ["chips", filter],
    queryFn: () => listChipsFn({ data: filter }),
    refetchInterval: 30000,
  });
export const Route = createFileRoute("/_authenticated/chips")({
  validateSearch: (
    raw: Record<string, unknown> & SearchSchemaInput,
  ): ChipFilter & { importId?: string } => {
    const r = chipFilterSchema.safeParse({ ...raw, page: Number(raw["page"] ?? 0) });
    const base = r.success ? r.data : chipFilterSchema.parse({});
    const id = raw["importId"];
    return typeof id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      ? { ...base, importId: id }
      : base;
  },
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "chips.editar")) throw redirect({ to: "/painel" });
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    deps.importId ? undefined : context.queryClient.ensureQueryData(chipsQuery(deps)),
  head: () => ({
    meta: [
      { title: "Chips M2M | CarBlock" },
      {
        name: "description",
        content: "Cadastro e acompanhamento de chips M2M, ativação e cancelamento.",
      },
      { property: "og:title", content: "Chips M2M | CarBlock" },
      {
        property: "og:description",
        content: "Gestão interna de linhas, carência de ativação e histórico de chips CarBlock.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  pendingComponent: () => (
    <div role="status" aria-label="Carregando chips" className="space-y-4">
      <div className="h-9 w-48 animate-pulse rounded-lg bg-muted" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-muted" />
    </div>
  ),
  errorComponent: ({ error, reset }) => (
    <Alert variant="destructive">
      <AlertDescription>
        {error instanceof Error ? error.message : "Não foi possível carregar os chips."}
        <Button variant="outline" className="ml-3" onClick={reset}>
          Tentar novamente
        </Button>
      </AlertDescription>
    </Alert>
  ),
  component: ChipsRoutePage,
});

function ChipsRoutePage() {
  const { importId } = Route.useSearch();
  return importId ? <ImportedChipList key={importId} id={importId} /> : <ChipsPage />;
}
function ChipsPage() {
  const admin = Route.useRouteContext().me.role === "administrador";
  const filter = Route.useSearch();
  const navigate = Route.useNavigate();
  const [linkChip, setLinkChip] = useState<ChipRow | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const qc = useQueryClient();
  const q = useSuspenseQuery(chipsQuery(filter));
  const getOptions = useServerFn(chipOptionsFn);
  const options = useQuery({ queryKey: ["chip-options"], queryFn: () => getOptions() });
  const [form, setForm] = useState<{ initial: ChipRow | null; focus?: ChipField } | null>(null);
  const [action, setAction] = useState<{ chip: ChipRow; action: ChipAction } | null>(null);
  const [history, setHistory] = useState<ChipRow | null>(null);
  const [discard, setDiscard] = useState<ChipRow | null>(null);
  const [revert, setRevert] = useState<ChipRow | null>(null);
  const patch = (changes: Partial<ChipFilter>) =>
    navigate({
      to: ".",
      search: (prev) => ({ ...prev, ...changes, page: changes.page ?? 0 }),
      replace: true,
    });
  const refresh = () => atualizarIndicadoresDeChips(qc);
  // Preserve a página e a revisão em edição durante as atualizações periódicas.
  const latest = useRef(q.data);
  useEffect(() => {
    latest.current = q.data;
  }, [q.data]);
  const [snapshot, freeze] = useState<typeof q.data | null>(null);
  const lock = useCallback((editing: boolean) => {
    freeze((previous) => (editing ? (previous ?? latest.current) : null));
  }, []);
  const dirty = snapshot !== null;
  const data = snapshot ?? q.data;
  function status(chip: ChipRow) {
    return (
      <Badge
        variant={
          chip.status === "ativo"
            ? "default"
            : chip.status === "cancelado"
              ? "outline"
              : "secondary"
        }
        className={`whitespace-nowrap status-${chip.status}`}
      >
        {CHIP_LABELS[chip.status]}
      </Badge>
    );
  }
  function issues(chip: ChipRow & { client_active?: boolean }) {
    return (
      admin && (
        <ChipIssues
          line={chip}
          active={!!chip.client_active}
          disabled={!options.data}
          edit={(focus) => setForm({ initial: chip, focus })}
        />
      )
    );
  }
  function clientName(
    chip: ChipRow & { client_name?: string | null; client_email?: string | null },
  ) {
    if (chip.reseller_id)
      return (
        <Link
          className="block text-xs font-medium text-primary underline underline-offset-2"
          to="/revendedores/$id"
          params={{ id: chip.reseller_id }}
        >
          Ver revendedor
        </Link>
      );
    return chip.client_id ? (
      <div className="max-w-72 space-y-1">
        <button
          type="button"
          className="block max-w-52 break-words text-left text-xs font-medium text-primary underline underline-offset-2"
          title="Abrir ficha do cliente"
          onClick={() => setCustomerId(chip.client_id!)}
        >
          {chip.client_name ?? "Ver cliente"}
        </button>
        <CustomerEmail email={chip.client_email} />
      </div>
    ) : null;
  }
  function grace(chip: ChipRow) {
    if (chip.status !== "aguardando_ativacao")
      return <span className="text-muted-foreground">—</span>;
    // Sem data de compra não há prazo de ativação: mostra como pendente de data
    // em vez de inventar um vencimento.
    const deadline = chip.activation_deadline_override ?? chip.activation_deadline;
    if (!deadline)
      return (
        <span
          className="text-xs text-muted-foreground"
          title="Informe a data de compra para calcular o prazo"
        >
          Data de compra pendente
        </span>
      );
    const g = deadlineState(deadline, data.today, data.alertDays);
    return (
      <div>
        <div className="text-sm tabular-nums">{formatLocalDate(deadline)}</div>
        <Badge
          variant={g === "vencida" ? "destructive" : g === "proxima" ? "secondary" : "outline"}
          className="mt-1"
        >
          {g === "vencida"
            ? "Vencida"
            : g === "proxima"
              ? `Vence em até ${data.alertDays} dias`
              : "No prazo"}
        </Badge>
      </div>
    );
  }
  function actions(chip: ChipRow) {
    return (
      <div className="flex items-center gap-1">
        {chip.status === "inativo" && canExecuteChipAction(chip, "chip_ativado") && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAction({ chip, action: "chip_ativado" })}
          >
            Ativar linha
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          title="Editar chip"
          aria-label={`Editar ICCID ${chip.iccid}`}
          disabled={!options.data || chip.status === "descartado"}
          onClick={() => setForm({ initial: chip })}
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Histórico do chip"
          aria-label={`Histórico ICCID ${chip.iccid}`}
          onClick={() => setHistory(chip)}
        >
          <History className="h-4 w-4" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              aria-label={`Ações ICCID ${chip.iccid}`}
              title="Alterar situação"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!chip.client_id &&
              !chip.reseller_id &&
              ["ativo", "aguardando_ativacao"].includes(chip.status) && (
                <DropdownMenuItem onSelect={() => setLinkChip(chip)}>
                  Vincular a cliente
                </DropdownMenuItem>
              )}
            {chip.client_id &&
              !chip.reseller_id &&
              ["ativo", "aguardando_ativacao"].includes(chip.status) && (
                <DropdownMenuItem onSelect={() => setLinkChip(chip)}>
                  Transferir para outro cliente
                </DropdownMenuItem>
              )}
            {CHIP_ACTIONS.filter(
              (a) =>
                a !== "chip_descartado" &&
                a !== "chip_cancelamento_enviado" &&
                canExecuteChipAction(chip, a),
            ).map((a) => (
              <DropdownMenuItem key={a} onSelect={() => setAction({ chip, action: a })}>
                {ACTION_LABELS[a]}
              </DropdownMenuItem>
            ))}
            {canExecuteChipAction(chip, "chip_cancelamento_enviado") && (
              <DropdownMenuItem
                onSelect={() =>
                  void navigate({ to: "/cancelamentos", search: { iccid: chip.iccid } })
                }
              >
                Enviar para cancelamento (motivo obrigatório)
              </DropdownMenuItem>
            )}
            {/* Corrige o inativo que na verdade a operadora cancelou. */}
            {chip.status === "inativo" && (
              <DropdownMenuItem onSelect={() => setRevert(chip)}>
                Corrigir: está cancelado
              </DropdownMenuItem>
            )}
            {/* Descarte: separado porque cobra motivo e não tem volta. */}
            {chip.status !== "descartado" && (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                disabled={Boolean(chip.client_id || chip.reseller_id)}
                onSelect={() => setDiscard(chip)}
              >
                {chip.client_id || chip.reseller_id
                  ? "Desvincule antes de descartar"
                  : ACTION_LABELS["chip_descartado"]}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }
  function select(
    value: string,
    label: string,
    items: { id: string; name: string }[],
    onChange: (v: string) => void,
  ) {
    return (
      <Select value={value || "todos"} onValueChange={(v) => onChange(v === "todos" ? "" : v)}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">{label}: todas</SelectItem>
          {items.map((i) => (
            <SelectItem key={i.id} value={i.id}>
              {i.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  const [table, setTable] = useState(false),
    [id, pick] = useState(""),
    [tab, change] = useState(0),
    [reset, resetForm] = useState(0);
  const [alerts, showAlerts] = useState(false),
    [mobile, openMobile] = useState(false);
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm("Descartar alterações do chip?"),
    enableBeforeUnload: dirty,
  });
  const catalog = useQuery({
    queryKey: ["fleet", "models"],
    queryFn: () => fleet<Model[]>({ op: "catalog" }),
  });
  type Row = (typeof data.rows)[number];
  function model(c: Row) {
    const m = c.tracker_model;
    if (!m) return "Sem modelo";
    return (
      m +
      " · " +
      (catalog.data?.find((t) =>
        [t.key, ...(t.aliases ?? [])].includes(m.toUpperCase().replace(/[ ._-]/g, "")),
      )?.tech ?? "Revisar")
    );
  }
  function linked(c: Row) {
    return !!c.client_id && c.status === "ativo" && c.client_active && !c.reseller_id;
  }
  function warning(c: Row) {
    return (
      (linked(c) && !c.tracker_mode && "Rastreador sem definição de compra ou locação") ||
      (linked(c) &&
        priceReview(c.plan_cents ?? c.sale_cents, c.plan_cents ? (c.plan_months ?? 1) : 1)) ||
      (c.status === "aguardando_ativacao" &&
        c.activation_deadline &&
        c.activation_deadline <= data.today &&
        "Conferir prazo de ativação") ||
      (admin && chipIssues(c, !!c.client_active).length > 0 && "Completar cadastro")
    );
  }
  const rows = alerts ? data.rows.filter(warning) : data.rows;
  const c = rows.find((r) => r.id === id) ?? rows[0];
  const leave = () => !dirty || window.confirm("Descartar alterações do chip?");
  function copy(label: string, value?: string | null) {
    return (
      value && (
        <button
          className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-300"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.success(label + " copiado");
            } catch {
              toast.error("Não foi possível copiar");
            }
          }}
        >
          <Copy size={14} />
          {label}
        </button>
      )
    );
  }
  return (
    <div className="cb-desk space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-bold tracking-tight">Chips M2M</h1>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <ListSearch
            className="pl-9"
            placeholder="Linha, ICCID ou IMEI"
            aria-label="Buscar chips"
            maxLength={100}
            value={filter.q}
            onSearch={(q) => patch({ q })}
          />
        </div>
        <div className="w-48 max-w-full">
          {select(filter.carrier, "Operadora", options.data?.carriers ?? [], (v) =>
            patch({ carrier: v }),
          )}
        </div>
        <Button
          variant={alerts ? "default" : "outline"}
          disabled={table}
          onClick={() => {
            if (leave()) {
              showAlerts(!alerts);
              openMobile(false);
            }
          }}
        >
          <TriangleAlert />
          Com alertas na página
        </Button>
        <Button
          onClick={() => {
            if (leave()) setForm({ initial: null });
          }}
          disabled={!options.data}
        >
          <Plus className="mr-2 h-4 w-4" />
          Novo chip
        </Button>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Button
          variant="outline"
          onClick={() => {
            if (leave()) {
              setTable(!table);
              showAlerts(false);
              openMobile(false);
            }
          }}
        >
          {table ? "Ver fichas" : "Ver tabela"}
        </Button>
        <Button variant={filter.status === "inativo" ? "default" : "outline"} asChild>
          <Link to="/chips" search={chipFilterSchema.parse({ status: "inativo" })}>
            Inativos — ativar ou tratar
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/importacao">Importar</Link>
        </Button>
        {admin && <QualityReview chipsOnly />}
        <ExportDialog module="chips" filter={filter} xlsxOnly />
        <Button
          variant="outline"
          size="icon"
          title="Atualizar chips"
          aria-label="Atualizar chips"
          onClick={refresh}
        >
          <RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} />
        </Button>
      </div>
      <details>
        <summary className="cursor-pointer font-medium text-sm">
          Indicadores e filtros avançados ·{" "}
          {CHIP_LABELS[filter.status as keyof typeof CHIP_LABELS] ?? "Todos"}
        </summary>
        <div className="space-y-3 py-3">
          <ChipsOverview />
          {filter.status === "inativo" && (
            <Alert>
              <AlertDescription>
                As linhas inativas continuam disponíveis. Para ativar uma linha, clique em
                <strong> Ativar linha</strong> na sua linha (confirme a data real de ativação). Para
                cancelar, vá a Cancelamentos e informe o motivo obrigatório. Para vincular,
                desvincular ou transferir, use o cadastro do chip e as ferramentas de clientes ou
                revendedores. O descarte é a única baixa definitiva.
              </AlertDescription>
            </Alert>
          )}
          <Tabs
            value={filter.status}
            onValueChange={(s) => patch({ status: s as ChipFilter["status"] })}
          >
            <div className="overflow-x-auto">
              <TabsList className="h-auto min-w-max">
                <TabsTrigger value="todos">Todos</TabsTrigger>
                {CHIP_STATUS.map((s) => (
                  <TabsTrigger key={s} value={s}>
                    {CHIP_LABELS[s]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {select(
              filter.supplier,
              "Fornecedor",
              options.data?.suppliers.map((s) => ({ id: s.id, name: s.company_name })) ?? [],
              (v) => patch({ supplier: v }),
            )}
            <Select
              value={filter.grace}
              onValueChange={(v) => patch({ grace: v as ChipFilter["grace"] })}
            >
              <SelectTrigger aria-label="Carência">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Carência: todas</SelectItem>
                <SelectItem value="no_prazo">No prazo</SelectItem>
                <SelectItem value="proxima">
                  Próxima do vencimento ({data.alertDays} dias)
                </SelectItem>
                <SelectItem value="vencida">Vencida</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter.sem_imei === "true" ? "sim" : "todos"}
              onValueChange={(v) => patch({ sem_imei: v === "sim" ? "true" : "" })}
            >
              <SelectTrigger aria-label="Filtrar por IMEI">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">IMEI: todos</SelectItem>
                <SelectItem value="sim">Só sem IMEI</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter.sem_venda === "true" ? "sim" : "todos"}
              onValueChange={(v) => patch({ sem_venda: v === "sim" ? "true" : "" })}
            >
              <SelectTrigger aria-label="Filtrar por valor de venda">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Venda: todas</SelectItem>
                <SelectItem value="sim">Só sem valor de venda</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter.sort}
              onValueChange={(v) => patch({ sort: v as ChipFilter["sort"] })}
            >
              <SelectTrigger aria-label="Ordenação">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="atualizado">Atualização mais recente</SelectItem>
                <SelectItem value="linha">Linha: crescente</SelectItem>
                <SelectItem value="iccid">ICCID: crescente</SelectItem>
                <SelectItem value="limite">Limite de ativação: crescente</SelectItem>
                <SelectItem value="compra">Compra mais recente</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={() =>
                navigate({ to: ".", search: chipFilterSchema.parse({}), replace: true })
              }
            >
              Limpar filtros
            </Button>
          </div>
        </div>
      </details>
      {options.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {options.error.message}
            <Button variant="outline" className="ml-2" onClick={() => options.refetch()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        {filter.sem_imei === "true" && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              Mostrando só os chips <b>sem IMEI</b> em{" "}
              {filter.status === "todos" ? "todas as situações" : CHIP_LABELS[filter.status]}
            </span>
            {/* O filtro sozinho mostra todas as situações, inclusive cancelado e
                inativo. Quem quer o que falta completar de verdade quer os
                ativos — por isso o atalho, em vez de obrigar a caçar o filtro. */}
            {filter.status !== "ativo" && (
              <button
                type="button"
                onClick={() => patch({ status: "ativo" })}
                className="rounded border border-amber-400/60 px-1.5 py-0.5 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                ver só os ativos
              </button>
            )}
            <button
              type="button"
              onClick={() => patch({ sem_imei: "", status: "todos" })}
              className="text-amber-800/80 underline-offset-2 hover:underline dark:text-amber-300/80"
            >
              limpar
            </button>
          </div>
        )}
        {filter.sem_venda === "true" && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              Mostrando só as linhas <b>em uso sem valor de venda</b> — sem ele o lucro não fecha no
              painel
            </span>
            <button
              type="button"
              onClick={() => patch({ sem_venda: "" })}
              className="text-amber-800/80 underline-offset-2 hover:underline dark:text-amber-300/80"
            >
              limpar
            </button>
          </div>
        )}
        <span className="text-muted-foreground">{plural(data.total, "chip")}</span>
        {q.isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>
      {!data.rows.length ? (
        <div className="border-y py-14 text-center">
          <Cpu className="mx-auto mb-3 h-8 w-8 text-primary" />
          <h2 className="font-semibold">
            {data.counts.total ? "Nenhum chip encontrado" : "Nenhum chip cadastrado"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.counts.total
              ? "Nenhum resultado para os filtros selecionados."
              : "Os chips cadastrados aparecerão aqui."}
          </p>
        </div>
      ) : !table ? (
        <div className={"cb-layout " + (mobile && c ? "cb-mobile-open" : "")}>
          <aside className="cb-list">
            <h2 className="px-5 py-4 font-semibold">
              {alerts ? "Alertas nesta página" : "Chips nesta página"} · {rows.length}
            </h2>
            {!rows.length && (
              <p className="p-5">Nenhum alerta nesta página. Avance ou desmarque o filtro.</p>
            )}
            <div className="max-h-[76dvh] overflow-y-auto">
              {rows.map((r) => (
                <button
                  key={r.id}
                  aria-pressed={r.id === c?.id}
                  className={
                    "w-full text-left border-t p-4 flex gap-3 " +
                    (r.id === c?.id
                      ? "bg-teal-50 dark:bg-teal-950 border-l-4 border-l-teal-600"
                      : "hover:bg-muted")
                  }
                  onClick={() => {
                    if (c?.id !== r.id) {
                      if (!leave()) return;
                      pick(r.id);
                      change(0);
                    }
                    openMobile(true);
                  }}
                >
                  <span className="cb-avatar">
                    <CardSim />
                  </span>
                  <div className="min-w-0 flex-1 break-words">
                    <div className="flex flex-wrap justify-between gap-1">
                      <strong>{r.msisdn || r.iccid}</strong>
                      {status(r)}
                    </div>
                    <div>{r.client_name || (r.reseller_id ? "Revendedor" : "Sem cliente")}</div>
                    <div className="text-sm">
                      {[r.vehicle_model, r.vehicle_plate].filter(Boolean).join(" · ")}
                    </div>
                    <div className="text-muted-foreground text-sm">
                      {r.carrier_name} · {model(r)}
                    </div>
                    {warning(r) && (
                      <div className="text-xs text-amber-700 dark:text-amber-300">{warning(r)}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </aside>
          {c && (
            <section className="cb-record" key={c.id}>
              <button className="cb-back" onClick={() => openMobile(false)}>
                ← Voltar à lista
              </button>
              <div className="flex items-center flex-wrap gap-3">
                <span className="cb-avatar">
                  <CardSim size={30} />
                </span>
                <div className="min-w-0 mr-auto break-words">
                  <div className="flex items-center flex-wrap gap-2">
                    <h2 className="text-2xl font-bold">{c.msisdn || "Linha sem número"}</h2>
                    {status(c)}
                  </div>
                  {clientName(c)}
                  <div className="flex flex-wrap gap-3 mt-2">
                    {copy("Linha", c.msisdn)}
                    {copy("ICCID", c.iccid)}
                    {copy("IMEI", c.imei)}
                  </div>
                </div>
                {c.client_id && (
                  <Button variant="outline" onClick={() => setCustomerId(c.client_id!)}>
                    Ver cliente
                  </Button>
                )}
                {!dirty && actions(c)}
              </div>
              <div className="grid grid-cols-2 xl:grid-cols-4 bg-[#291044] rounded-xl text-white gap-4 p-5">
                {[
                  ["Operadora", c.carrier_name],
                  ["Propriedade", "CarBlock"],
                  [
                    "Valor de compra",
                    c.cost_cents == null
                      ? "—"
                      : (c.cost_cents / 100).toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        }),
                  ],
                  [
                    "Plano",
                    periods[c.plan_months as keyof typeof periods] ??
                      (c.sale_cents ? "Mensal" : "A definir"),
                  ],
                ].map(([k, v]) => (
                  <div key={k}>
                    <div className="text-sm text-purple-200">{k}</div>
                    <strong className="text-lg break-words">{v}</strong>
                  </div>
                ))}
              </div>
              {warning(c) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
                  <div className="flex items-center gap-2">
                    <TriangleAlert size={18} />
                    {warning(c)}
                  </div>
                  {dirty ? (
                    <p>Salve ou cancele a edição antes de abrir outra correção.</p>
                  ) : linked(c) && c.client_id ? (
                    <LineAlerts
                      key={c.id}
                      chipId={c.id}
                      customer={{
                        id: c.client_id,
                        name: c.client_name ?? "Cliente",
                        active: true,
                        document: "",
                      }}
                      refresh={refresh}
                    />
                  ) : (
                    c.status === "aguardando_ativacao" && (
                      <button
                        className="underline"
                        onClick={() => {
                          change(0);
                          requestAnimationFrame(() => {
                            const el = document.getElementById("chip-deadline");
                            if (!el) return;
                            const details = el.closest("details");
                            if (details) details.open = true;
                            el.focus();
                            el.scrollIntoView?.({ block: "center" });
                            el.classList.add("ring-2", "ring-amber-500");
                          });
                        }}
                      >
                        Clique aqui para conferir a data limite de ativação
                      </button>
                    )
                  )}
                  {!dirty && issues(c)}
                </div>
              )}
              <button
                className="flex flex-wrap gap-2 justify-between rounded-xl border p-3 font-medium text-left"
                onClick={() => change(1)}
              >
                <span>
                  {[c.vehicle_model, c.vehicle_plate].filter(Boolean).join(" · ") ||
                    "Sem veículo informado"}
                </span>
                <span>{model(c)} ›</span>
              </button>
              <div className="flex flex-wrap gap-4 border-b text-sm font-medium">
                {["Editar chip", "Veículo e rastreador", "Plano e valores", "Histórico"].map(
                  (name, i) => (
                    <button
                      key={name}
                      className={
                        "pb-2 " + (tab === i ? "text-teal-600 border-b-2 border-teal-600" : "")
                      }
                      onClick={() => (i === 3 ? setHistory(c) : change(i))}
                    >
                      {name}
                    </button>
                  ),
                )}
              </div>
              {c.status === "descartado" ? (
                <p>Chip descartado · ICCID {c.iccid}</p>
              ) : (
                options.data &&
                !form && (
                  <ChipFormDialog
                    key={c.revision + "-" + reset}
                    inline={{ tab, change, lock }}
                    options={options.data}
                    initial={c}
                    onClose={() => resetForm((n) => n + 1)}
                    onSaved={refresh}
                  />
                )
              )}
              <div className="text-xs text-muted-foreground">
                {c.supplier_name} · Compra {formatLocalDate(c.purchase_date)} · Ativação{" "}
                {formatLocalDate(c.activation_date)}
                {grace(c)}
              </div>
            </section>
          )}
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Linha / ICCID</TableHead>
                  <TableHead>Operadora / Fornecedor</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead>Limite / Carência</TableHead>
                  <TableHead>Compra / Ativação</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <div className="font-semibold">{c.msisdn ?? "—"}</div>
                      <div className="mt-1 font-mono text-xs">{c.iccid}</div>
                      <div className="text-xs text-muted-foreground">IMEI: {c.imei ?? "—"}</div>
                    </TableCell>
                    <TableCell>
                      <div>{c.carrier_name}</div>
                      <div className="max-w-44 break-words text-xs text-muted-foreground">
                        {c.supplier_name}
                      </div>
                    </TableCell>
                    <TableCell>
                      {status(c)}
                      <div className="mt-1 text-xs text-muted-foreground">
                        {c.reseller_id
                          ? "Com revendedor"
                          : c.client_id
                            ? "Com vínculo"
                            : c.status === "ativo"
                              ? "Disponível para reutilização"
                              : c.status === "aguardando_ativacao"
                                ? "Estoque disponível"
                                : "Sem vínculo"}
                      </div>
                      {clientName(c)}
                      {c.client_id && c.status === "ativo" && c.client_active && (
                        <div className="text-xs font-semibold text-amber-700">
                          {priceReview(
                            c.plan_cents ?? c.sale_cents,
                            c.plan_cents ? (c.plan_months ?? 1) : 1,
                          )}
                        </div>
                      )}
                      {issues(c)}
                    </TableCell>
                    <TableCell>{grace(c)}</TableCell>
                    <TableCell>
                      <div className="text-xs">{formatLocalDate(c.purchase_date)}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatLocalDate(c.activation_date)}
                      </div>
                    </TableCell>
                    <TableCell>{actions(c)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
            {data.rows.map((c) => (
              <Card key={c.id} className="min-w-0 rounded-lg">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold">{c.msisdn ?? "Sem linha"}</div>
                      <div className="break-all font-mono text-xs">{c.iccid}</div>
                    </div>
                    {status(c)}
                  </div>
                  {clientName(c)}
                  {c.client_id && c.status === "ativo" && c.client_active && (
                    <div className="text-xs font-semibold text-amber-700">
                      {priceReview(
                        c.plan_cents ?? c.sale_cents,
                        c.plan_cents ? (c.plan_months ?? 1) : 1,
                      )}
                    </div>
                  )}
                  {issues(c)}
                  <div className="text-sm">
                    {c.carrier_name} · {c.supplier_name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    IMEI: {c.imei ?? "—"}
                    <br />
                    Compra: {formatLocalDate(c.purchase_date)} · Ativação:{" "}
                    {formatLocalDate(c.activation_date)}
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    {grace(c)}
                    {actions(c)}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!filter.page}
          onClick={() => patch({ page: filter.page - 1 })}
        >
          Anterior
        </Button>
        <span className="text-sm">
          Página {filter.page + 1} de {Math.max(1, Math.ceil(data.total / data.pageSize))}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={(filter.page + 1) * data.pageSize >= data.total}
          onClick={() => patch({ page: filter.page + 1 })}
        >
          Próxima
        </Button>
      </div>
      {linkChip && (
        <StockAssignment
          chip={{
            ...linkChip,
            client_id: linkChip.client_id ?? null,
            vehicle_model: linkChip.vehicle_model ?? null,
            vehicle_plate: linkChip.vehicle_plate ?? null,
          }}
          onClose={() => setLinkChip(null)}
          onSaved={refresh}
        />
      )}
      {customerId && (
        <ChipCustomerDetails
          id={customerId}
          onClose={() => setCustomerId(null)}
          onSaved={refresh}
        />
      )}
      {form && options.data && (
        <ChipFormDialog
          {...(form.focus ? { focusPrice: form.focus } : {})}
          initial={form.initial}
          options={options.data}
          onClose={() => setForm(null)}
          onSaved={refresh}
        />
      )}
      {action && <ChipActionDialog {...action} onClose={() => setAction(null)} onSaved={refresh} />}
      {discard && (
        <ChipDiscardDialog chip={discard} onClose={() => setDiscard(null)} onSaved={refresh} />
      )}
      {revert && (
        <ChipRevertDialog chip={revert} onClose={() => setRevert(null)} onSaved={refresh} />
      )}
      {history && <ChipHistoryDialog chip={history} onClose={() => setHistory(null)} />}
    </div>
  );
}
