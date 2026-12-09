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
  RefreshCw,
  Undo2,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import {
  ackStockRequestFn,
  saveStockMinFn,
  stockBoardFn,
  stockRequestsListFn,
  undoStockRequestFn,
} from "@/lib/api/suppliers.functions";
import {
  STOCK_SITUACAO_CLASSE,
  STOCK_SITUACAO_LABEL,
  agruparPorFornecedor,
  textoPedido,
  type StockPair,
} from "@/lib/stock-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

/** Consulta única do quadro de estoque, compartilhada pela tela e pelos campos. */
export function useStockBoard() {
  const fn = useServerFn(stockBoardFn);
  return useQuery({
    queryKey: ["stock-board"],
    queryFn: () => fn(),
    refetchInterval: 60000,
    staleTime: 20000,
  });
}

/* ---------------------------------------------------------------------- */
/* Linha: barra de proporção + ações                                       */
/* ---------------------------------------------------------------------- */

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
        />
      )}
    </div>
  );
}

function LinhaEstoque({ par }: { par: StockPair }) {
  const qc = useQueryClient();
  const pedir = useServerFn(ackStockRequestFn);
  const desfazer = useServerFn(undoStockRequestFn);
  const salvarMin = useServerFn(saveStockMinFn);
  const [min, setMin] = useState("");

  const atualizar = () => {
    void qc.invalidateQueries({ queryKey: ["stock-board"] });
    void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    void qc.invalidateQueries({ queryKey: ["stock-requests"] });
  };

  const pedido = useMutation({
    mutationFn: () =>
      pedir({ data: { alert_key: par.alert_key, quantity: par.sugestao_pedido, note: null } }),
    onSuccess: (r) => {
      toast.success(`Pedido registrado: ${r.quantity} linha(s) de ${r.carrier_name ?? "chip"}.`);
      atualizar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível registrar."),
  });

  const volta = useMutation({
    mutationFn: () => desfazer({ data: { request_id: par.ultimo_pedido! } }),
    onSuccess: () => {
      toast.success("Pedido desfeito. O aviso volta ao sino.");
      atualizar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível desfazer."),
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
      toast.success("Mínimo salvo.");
      setMin("");
      atualizar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  return (
    <div className={cn("rounded-lg p-3", STOCK_SITUACAO_CLASSE[par.situacao])}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{par.carrier_name}</span>
            <Badge
              variant={par.situacao === "ok" ? "secondary" : par.situacao === "atencao" ? "outline" : "destructive"}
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
              <span className="text-[10px] text-muted-foreground">mínimo herdado do fornecedor</span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
            <span className="tabular-nums">
              <strong className="text-base">{par.estoque}</strong>{" "}
              <span className="text-muted-foreground">de {par.minimo} (mínimo)</span>
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">{par.disponiveis} prontas</span>
            {par.aguardando > 0 && (
              <span className="text-blue-700 dark:text-blue-400">{par.aguardando} aguardando</span>
            )}
            {par.inativas > 0 && (
              <span className="text-muted-foreground">{par.inativas} inativas (não servem)</span>
            )}
          </div>

          <div className="mt-2">
            <Barra par={par} />
          </div>

          {par.falta > 0 && (
            <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">
              Falta {par.falta} para o mínimo · sugerido comprar{" "}
              <strong>{par.sugestao_pedido}</strong>
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Mínimo desta operadora:</span>
            <Input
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
              disabled={minimuto == null || min.trim() === "" || minimo.isPending}
              onClick={() => minimo.mutate(Number(min) >= 0 ? Number(min) : 0)}
            >
              <Check className="h-3 w-3" />
            </Button>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-1.5">
          <Button size="sm" onClick={() => pedido.mutate()} disabled={pedido.isPending}>
            <PackagePlus className="mr-1.5 h-4 w-4" />
            Pedido feito
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-xs"
            title="Copia o texto pronto para mandar ao fornecedor"
            onClick={() => {
              void navigator.clipboard
                .writeText(textoPedido(par))
                .then(() => toast.success("Texto do pedido copiado."))
                .catch(() => toast.error("O navegador não deixou copiar."));
            }}
          >
            Copiar pedido
          </Button>
          {par.pedido_pendente && par.ultimo_pedido && (
            <Button
              size="sm"
              variant="ghost"
              className="text-xs"
              onClick={() => volta.mutate()}
              disabled={volta.isPending}
            >
              <Undo2 className="mr-1 h-3 w-3" /> Desfazer
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Painel                                                                 */
/* ---------------------------------------------------------------------- */

export function PainelEstoque() {
  const q = useStockBoard();
  const [mostrarOk, setMostrarOk] = useState(false);
  const pedidos = useServerFn(stockRequestsListFn);
  const historico = useQuery({
    queryKey: ["stock-requests"],
    queryFn: () => pedidos({ data: {} }),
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
    { t: "Prontas para vender", v: r.disponiveis, c: "text-emerald-700 dark:text-emerald-400", I: Warehouse, a: "Ativas, sem cliente e sem revendedor" },
    { t: "Aguardando ativação", v: r.aguardando, c: "text-blue-700 dark:text-blue-400", I: Clock, a: "Chegaram e ainda não foram ativadas" },
    { t: "Estoque total", v: r.estoque, c: "text-violet-700 dark:text-violet-400", I: Boxes, a: "Disponíveis + aguardando ativação" },
    { t: "Inativas (não servem)", v: r.inativas, c: "text-slate-700 dark:text-slate-300", I: AlertTriangle, a: "Não podem ser ativadas nem vendidas" },
  ];

  const grupos = agruparPorFornecedor(q.data.rows)
    .map((g) => ({ ...g, pares: mostrarOk ? g.pares : g.pares.filter((p) => p.situacao !== "ok") }))
    .filter((g) => g.pares.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Estoque de chips</h1>
          <p className="text-sm text-muted-foreground">
            Uma linha por fornecedor e operadora. Conta só o que serve para vender.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setMostrarOk((v) => !v)}>
            {mostrarOk ? "Ocultar os em dia" : "Mostrar todos"}
          </Button>
          <Button variant="outline" size="icon" onClick={() => q.refetch()} title="Atualizar">
            <RefreshCw className={cn("h-4 w-4", q.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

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

      {r.abaixo > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <strong>{r.abaixo}</strong> combinação(ões) de fornecedor e operadora no mínimo ou
            abaixo{r.zerados > 0 ? `, sendo ${r.zerados} zerada(s)` : ""}.
          </AlertDescription>
        </Alert>
      )}

      <section className="space-y-4">
        {grupos.length === 0 && (
          <Card>
            <CardContent className="py-12 text-center">
              <PackageCheck className="mx-auto mb-3 h-10 w-10 text-emerald-600" />
              <p className="font-medium">Tudo em dia</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Nenhuma combinação de fornecedor e operadora no mínimo.
              </p>
            </CardContent>
          </Card>
        )}
        {grupos.map((g) => (
          <Card key={g.id}>
            <CardContent className="p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{g.nome}</h2>
                {g.contato && (
                  <span className="text-xs text-muted-foreground">contato: {g.contato}</span>
                )}
                <Badge variant="outline" className="text-[10px]">
                  {g.pares.length} operadora(s)
                </Badge>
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
                        <span className="block text-xs text-muted-foreground">{h.supplier_name}</span>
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
