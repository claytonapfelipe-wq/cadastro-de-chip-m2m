import {StockPicker} from "./StockPicker";
import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Boxes,
  Check,
  Clock,
  PackageCheck,
  PackagePlus,
  BellOff,
  BellRing,
  Plus,
  RefreshCw,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import {
  ackStockRequestFn,
  saveNoNewOrdersFn,
  saveStockMinFn,
  stockBoardFn,
  stockRequestsListFn,
} from "@/lib/api/suppliers.functions";
import {
  STOCK_SITUACAO_CLASSE,
  STOCK_SITUACAO_LABEL,
  agruparPorFornecedor,
  type StockRequestRow,
  type StockPair,
} from "@/lib/stock-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { cn, plural } from "@/lib/utils";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
import { chipFilterSchema } from "@/lib/chip-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

/** Quadro de estoque, usado pela tela e pelos campos de mínimo. */
export function useStockBoard() {
  const fn = useServerFn(stockBoardFn);
  return useQuery({
    queryKey: ["stock-board"],
    queryFn: () => fn(),
    refetchInterval: 60000,
    staleTime: 20000,
  });
}

/** Barra proporcional: verde = prontas, azul = aguardando, traço = mínimo. */
function Barra({ par }: { par: StockPair }) {
  const max = Math.max(par.minimo * 2, par.estoque, 1);
  const a = (par.disponiveis / max) * 100;
  const b = (par.aguardando / max) * 100;
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
      <div className="absolute inset-y-0 left-0 bg-emerald-500" style={{ width: `${a}%` }} />
      <div className="absolute inset-y-0 bg-blue-500" style={{ left: `${a}%`, width: `${b}%` }} />
      {par.minimo > 0 && (
        <div
          className="absolute inset-y-0 w-0.5 bg-foreground/70"
          style={{ left: `${Math.min((par.minimo / max) * 100, 100)}%` }}
          title={`Mínimo ${par.minimo}`}
        />
      )}
    </div>
  );
}

export function LinhaEstoque({ par }: { par: StockPair }) {
  const qc = useQueryClient();
  const pedir = useServerFn(ackStockRequestFn);
  const semNovosPedidos = useServerFn(saveNoNewOrdersFn);
  const salvarMin = useServerFn(saveStockMinFn);
  const [min, setMin] = useState("");

  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: ["stock-board"] });
    void qc.invalidateQueries({ queryKey: ["dashboard-geral"] });
    void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    void qc.invalidateQueries({ queryKey: ["stock-requests"] });
  };

  const pedido = useMutation({
    mutationFn: () =>
      pedir({ data: { alert_key: par.alert_key, quantity: par.sugestao_pedido, note: null } }),
    onSuccess: (r: { quantity: number; carrier_name: string | null }) => {
      toast.success(
        `Pedido registrado: ${plural(r.quantity, "linha")} de ${r.carrier_name ?? "chip"}. ` +
          "O aviso de estoque fica pausado por 5 dias úteis.",
      );
      atualizar();
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível registrar."),
  });

  const minimo = useMutation({
    mutationFn: (v: number) =>
      salvarMin({
        data: {
          supplier_id: par.supplier_id,
          carrier_id: par.carrier_id,
          min_stock: v,
          enabled: true,
        },
      }),
    onSuccess: () => {
      saveFeedback.success("Mínimo desta operadora salvo.");
      setMin("");
      atualizar();
    },
    onError: (e) => saveFeedback.error(e),
  });

  const semPedido = useMutation({
    mutationFn: (ligar: boolean) =>
      semNovosPedidos({
        data: {
          supplier_id: par.supplier_id,
          carrier_id: par.carrier_id ?? null,
          no_new_orders: ligar,
        },
      }),
    onSuccess: (_r, ligar) => {
      toast.success(
        ligar
          ? "Esta linha não recebe mais aviso de estoque mínimo."
          : "Aviso de estoque mínimo voltou a valer para esta linha.",
      );
      atualizar();
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar essa opção."),
  });

  const podeEditarMin = min.trim() !== "" && /^\d+$/.test(min.trim());

  return (
    <div className={cn("rounded-lg p-3", STOCK_SITUACAO_CLASSE[par.situacao])}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{par.carrier_name}</span>
            <Badge
              variant={
                par.situacao === "ok"
                  ? "secondary"
                  : par.situacao === "atencao"
                    ? "outline"
                    : "destructive"
              }
              className="text-[10px] font-semibold uppercase tracking-wide"
            >
              {STOCK_SITUACAO_LABEL[par.situacao]}
            </Badge>
            {par.pedido_pendente && (
              <Badge variant="secondary" className="text-[10px]">
                <PackageCheck className="mr-1 h-3 w-3" />
                Pedido feito
              </Badge>
            )}
            {par.minimo_herdado && par.minimo > 0 && (
              <span className="text-[10px] text-muted-foreground">
                mínimo herdado do fornecedor
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
            <span className="tabular-nums">
              <strong className="text-base">{par.estoque}</strong>
              {/* Sem mínimo definido, "de 0 (mínimo)" não informa nada —
                  diz só quantas linhas existem. */}
              {par.minimo > 0 ? (
                <span className="text-muted-foreground"> de {par.minimo} (mínimo)</span>
              ) : (
                <span className="text-muted-foreground"> {par.estoque === 1 ? "linha" : "linhas"}</span>
              )}
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">
              {par.disponiveis} prontas
            </span>
            {par.aguardando > 0 && (
              <span className="text-blue-700 dark:text-blue-400">
                {par.aguardando} aguardando
              </span>
            )}
            {par.inativas > 0 && (
              <span className="text-muted-foreground">{par.inativas} inativas (não servem)</span>
            )}
          </div>

          <div className="mt-2">
            <Barra par={par} />
          </div>

          {/* Linha marcada como "não pedimos mais" não pode mandar comprar.
              Antes ela dizia "Falta 10 · sugerido comprar 20" com o selo SEM
              NOVOS PEDIDOS ao lado: uma instrução contradizendo a outra. */}
          {par.nao_pedir ? (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Não compramos mais esta linha — o aviso de estoque está desligado.
            </p>
          ) : (
            par.falta > 0 && (
              <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">
                Falta {plural(par.falta, "linha")} para o mínimo · sugerido comprar{" "}
                <strong>{par.sugestao_pedido}</strong>
              </p>
            )
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Mínimo desta operadora:</span>
            <Input
              aria-label={`Mínimo de ${par.carrier_name}`}
              type="number"
              min={0}
              max={100000}
              inputMode="numeric"
              className="h-7 w-16 text-xs"
              placeholder={String(par.minimo)}
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={!podeEditarMin || minimo.isPending}
              onClick={() => minimo.mutate(Number(min))}
            >
              <Check className="h-3 w-3" />
            </Button>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-1.5">
          {/* Numa linha sem pedidos, "Pedido feito" pediria reposição de algo
              que a CarBlock decidiu não comprar mais. Some, e fica só a opção
              de voltar atrás. */}
          {!par.nao_pedir && (
            <Button
              size="sm"
              onClick={() => pedido.mutate()}
              disabled={pedido.isPending}
              title="Registra o pedido e pausa o aviso por 5 dias úteis"
            >
              <PackagePlus className="mr-1.5 h-4 w-4" />
              {pedido.isPending ? "Registrando…" : "Pedido feito"}
            </Button>
          )}
          {par.disponiveis > 0 && !par.nao_pedir && (
            <p className="max-w-48 text-xs text-muted-foreground">
              Antes de comprar, confira as linhas ativas livres em Vincular chip.
            </p>
          )}
          <StockPicker par={par}/>
          {!par.nao_pedir && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs"
              asChild
              title="Abre o cadastro de chip já com este fornecedor e operadora"
            >
              <Link
                to="/chips"
                search={
                  chipFilterSchema.parse({
                    status: "todos",
                    supplier: par.supplier_id,
                    carrier: par.carrier_id ?? "",
                  }) as never
                }
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Adicionar estoque
              </Link>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-[11px] text-muted-foreground"
            disabled={semPedido.isPending || par.supplier_nao_pedir}
            onClick={() => semPedido.mutate(!par.nao_pedir)}
            title={
              par.nao_pedir
                ? "Voltar a avisar quando o estoque ficar baixo"
                : "Só estamos mantendo estas linhas ativas: para de avisar estoque mínimo"
            }
          >
            {par.supplier_nao_pedir ? (
              <><BellOff className="mr-1 h-3 w-3" /> Bloqueado pelo fornecedor</>
            ) : par.nao_pedir ? (
              <>
                <BellRing className="mr-1 h-3 w-3" /> Reativar aviso
              </>
            ) : (
              <>
                <BellOff className="mr-1 h-3 w-3" /> Não pedir esta linha
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function PainelEstoque() {
  const q = useStockBoard();
  const [filtro, setFiltro] = useState<"reposicao" | "sem_pedido" | "todos">("reposicao");
  const salvarSemPedidos = useServerFn(saveNoNewOrdersFn);
  const qc = useQueryClient();
  const fornecedorMutation = useMutation({
    mutationFn: (d: { supplier_id: string; no_new_orders: boolean }) => salvarSemPedidos({ data: { supplier_id: d.supplier_id, carrier_id: null, no_new_orders: d.no_new_orders } }),
    onSuccess: () => {
      saveFeedback.success("Política de reposição do fornecedor atualizada.");
      void qc.invalidateQueries({ queryKey: ["stock-board"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-geral"] });
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
      void qc.invalidateQueries({ queryKey: ["fornecedores"] });
    },
    onError: (e) => saveFeedback.error(e),
  });
  const pedidos = useServerFn(stockRequestsListFn);
  const historico = useQuery({
    queryKey: ["stock-requests"],
    queryFn: async () => (await pedidos({ data: {} })) as StockRequestRow[],
    staleTime: 30000,
  });

  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );

  if (q.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Não foi possível carregar o estoque.
          <Button size="sm" variant="outline" className="ml-3" onClick={() => q.refetch()}>
            Tentar de novo
          </Button>
        </AlertDescription>
      </Alert>
    );

  const r = q.data.resumo;
  const cartoes = [
    {
      t: "Prontas para vender",
      v: r.disponiveis,
      c: "text-emerald-700 dark:text-emerald-400",
      I: Warehouse,
      a: "Ativas, sem cliente e sem revendedor",
    },
    {
      t: "Aguardando ativação",
      v: r.aguardando,
      c: "text-blue-700 dark:text-blue-400",
      I: Clock,
      a: "Chegaram e ainda não foram ativadas",
    },
    {
      t: "Estoque total",
      v: r.estoque,
      c: "text-violet-700 dark:text-violet-400",
      I: Boxes,
      a: "Disponíveis + aguardando ativação",
    },
    {
      t: "Inativas (não servem)",
      v: r.inativas,
      c: "text-slate-700 dark:text-slate-300",
      I: AlertTriangle,
      a: "Não podem ser ativadas nem vendidas",
    },
  ];

  const grupos = agruparPorFornecedor(q.data.rows)
    .map((g) => {
      const visiveis = g.pares.filter((p) =>
        filtro === "todos" || (filtro === "sem_pedido" ? p.nao_pedir : !p.nao_pedir)
      );
      return {
        ...g,
        pares: visiveis,
        // Quantas operadoras ficaram escondidas por estarem em dia. Sem isso o
        // selo dizia "1 operadora" para um fornecedor que tem duas, e a pessoa
        // pensava que a outra tinha desaparecido do sistema.
        ocultas: g.pares.length - visiveis.length,
      };
    })
    .filter((g) => g.pares.length > 0);

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Operação"
        titulo="Estoque"
        descricao="Uma linha por fornecedor e operadora. Conta só o que serve para vender — ativas e aguardando ativação, sem cliente e sem revendedor."
        acoes={
          <>
            <Button variant={filtro === "reposicao" ? "default" : "outline"} size="sm" onClick={() => setFiltro("reposicao")}>Com reposição</Button>
            <Button variant={filtro === "sem_pedido" ? "default" : "outline"} size="sm" onClick={() => setFiltro("sem_pedido")}>Sem novos pedidos</Button>
            <Button variant={filtro === "todos" ? "default" : "outline"} size="sm" onClick={() => setFiltro("todos")}>Todos</Button>
            <Button variant="outline" size="icon" onClick={() => q.refetch()} title="Atualizar">
              <RefreshCw className={cn("h-4 w-4", q.isFetching && "animate-spin")} />
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cartoes.map(({ t, v, c, I, a }) => (
          <Card key={t}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-tight">{t}</p>
                  <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{a}</p>
                </div>
                <I className={cn("h-5 w-5 shrink-0", c)} />
              </div>
              <p className={cn("mt-3 text-3xl font-bold tabular-nums", c)}>
                {v.toLocaleString("pt-BR")}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Os alertas de reposição não são emitidos para fornecedores/operadoras marcados como sem novos pedidos.
        Esta configuração não desativa alertas de ativação ou cancelamento.
      </p>

      {r.abaixo > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <strong>{r.abaixo}</strong> combinação(ões) de fornecedor e operadora no mínimo ou
            abaixo{r.zerados > 0 ? `, sendo ${r.zerados} ${r.zerados === 1 ? "zerada" : "zeradas"}` : ""}.
          </AlertDescription>
        </Alert>
      )}

      <section className="space-y-4">
        {grupos.length === 0 && (
          <Card>
            <CardContent className="py-12 text-center">
              <PackageCheck className="mx-auto mb-3 h-10 w-10 text-emerald-600" />
              <p className="font-medium">Nenhum registro neste filtro</p>
              <p className="mt-1 text-sm text-muted-foreground">Use “Todos” para visualizar todas as combinações de fornecedor e operadora.</p>
            </CardContent>
          </Card>
        )}
        {grupos.map((g) => (
          <Card key={g.id}>
            <CardContent className="p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{g.nome}</h2>
                <Button size="sm" variant="outline" disabled={fornecedorMutation.isPending}
                  onClick={() => fornecedorMutation.mutate({ supplier_id: g.id, no_new_orders: !(g.pares[0]?.supplier_nao_pedir ?? false) })}
                  title="Define a política para todas as operadoras do fornecedor; não apaga chips nem pedidos">
                  {(g.pares[0]?.supplier_nao_pedir ?? false) ? "Reativar compras do fornecedor" : "Não comprar mais deste fornecedor"}
                </Button>
                {g.contato && (
                  <span className="text-xs text-muted-foreground">contato: {g.contato}</span>
                )}
                <Badge variant="outline" className="text-[10px]">
                  {plural(g.pares.length, "operadora")}
                </Badge>
                {g.ocultas > 0 && (
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                    + {plural(g.ocultas, "operadora", "operadoras")} oculta
                    {g.ocultas === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {g.pares.map((p) => (
                  <LinhaEstoque key={p.alert_key} par={p} />
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {(historico.data?.length ?? 0) > 0 && (
        <Card>
          <CardContent className="p-4">
            <h2 className="mb-3 font-semibold">Pedidos registrados</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="p-2">Quando</th>
                    <th className="p-2">Operadora</th>
                    <th className="p-2 text-right">Pedido</th>
                    <th className="p-2 text-right">Estoque</th>
                    <th className="p-2">Quem</th>
                  </tr>
                </thead>
                <tbody>
                  {historico.data!.slice(0, 20).map((h) => (
                    <tr key={h.id} className={cn("border-b", h.cancelled_at && "opacity-50")}>
                      <td className="whitespace-nowrap p-2 text-xs">
                        {formatDateTimeBR(h.requested_at)}
                      </td>
                      <td className="p-2">
                        {h.carrier_name ?? "—"}
                        <span className="block text-xs text-muted-foreground">
                          {h.supplier_name}
                        </span>
                      </td>
                      <td className="p-2 text-right font-semibold tabular-nums">{h.quantity}</td>
                      <td className="p-2 text-right tabular-nums text-muted-foreground">
                        {h.stock_at_request} / {h.min_at_request}
                      </td>
                      <td className="p-2 text-xs">
                        {h.cancelled_at ? "desfeito" : (h.requested_by_name ?? "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
