import { plural } from "@/lib/utils";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BellOff, BellRing, Check, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { saveNoNewOrdersFn, saveStockMinFn, stockBoardFn } from "@/lib/api/suppliers.functions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { StockPair, StockBoard } from "@/lib/stock-rules";

export type StockAlertValue = { enabled: boolean; min_stock: number };

/**
 * Aviso de estoque baixo: o mínimo vale para o fornecedor inteiro e cada
 * operadora pode ter o seu. O que fica em branco herda o do fornecedor.
 *
 * Os dois lugares mandam no mesmo alerta — a operadora que tem número próprio
 * usa o dela, as outras usam o do fornecedor.
 */
export function StockAlertField({
  value,
  onChange,
  supplierId,
  pares,
}: {
  value: StockAlertValue;
  onChange: (v: StockAlertValue) => void;
  /** Quando o fornecedor já existe, mostra o mínimo por operadora. */
  supplierId?: string | null;
  /** Situação atual de cada par, quando a tela já tiver carregado. */
  pares?: StockPair[];
}) {
  const qc = useQueryClient();
  const salvar = useServerFn(saveStockMinFn);
  const semPedidoFn = useServerFn(saveNoNewOrdersFn);
  const board = useServerFn(stockBoardFn);
  const [porOperadora, setPorOperadora] = useState<Record<string, string>>({});
  const [aberto, setAberto] = useState(false);

  // A tela do fornecedor não passa os pares: busca o quadro sozinha.
  const q = useQuery({
    queryKey: ["stock-board"],
    queryFn: async () => (await board()) as StockBoard,
    enabled: !!supplierId && !pares,
    staleTime: 20000,
  });
  const todos: StockPair[] = pares ?? q.data?.rows ?? [];

  const doFornecedor = useMemo(
    () => todos.filter((p) => p.supplier_id === supplierId),
    [todos, supplierId],
  );

  const salvarUm = useMutation({
    mutationFn: (v: { carrier_id: string; min_stock: number }) =>
      salvar({
        data: {
          supplier_id: supplierId!,
          carrier_id: v.carrier_id,
          min_stock: v.min_stock,
          enabled: true,
        },
      }),
    onSuccess: () => {
      toast.success("Mínimo da operadora salvo.");
      void qc.invalidateQueries({ queryKey: ["stock-board"] });
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  const semPedido = useMutation({
    mutationFn: (v: { carrier_id: string | null; no_new_orders: boolean }) =>
      semPedidoFn({
        data: {
          supplier_id: supplierId!,
          carrier_id: v.carrier_id,
          no_new_orders: v.no_new_orders,
        },
      }),
    onSuccess: (_r, v) => {
      toast.success(
        v.no_new_orders
          ? "Pronto: esta linha não pede mais reposição."
          : "Esta linha voltou a pedir reposição.",
      );
      void qc.invalidateQueries({ queryKey: ["stock-board"] });
      void qc.invalidateQueries({ queryKey: ["alerts-feed"] });
      void qc.invalidateQueries({ queryKey: ["fornecedores"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-start gap-3">
        <Checkbox
          id="s-stock-alert"
          checked={value.enabled}
          onCheckedChange={(v) => onChange({ ...value, enabled: v === true })}
        />
        <div className="space-y-1">
          <Label htmlFor="s-stock-alert" className="cursor-pointer">
            Avisar a equipe quando o estoque deste fornecedor estiver baixo
          </Label>
          <p className="text-xs text-muted-foreground">
            O aviso chega no sino de todos e se repete de 2 em 2 horas, em horário comercial, até
            alguém confirmar que o pedido foi feito. Conta só as linhas que servem para vender —
            ativas e aguardando ativação, sem cliente e sem revendedor.
          </p>
        </div>
      </div>

      {value.enabled && (
        <div className="space-y-3 pl-7">
          <div className="space-y-2">
            <Label htmlFor="s-min-stock">Mínimo do fornecedor (todas as operadoras)</Label>
            <div className="flex items-center gap-2">
              <Input
                id="s-min-stock"
                type="number"
                min={0}
                max={100000}
                inputMode="numeric"
                className="w-28"
                value={String(value.min_stock)}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  onChange({ ...value, min_stock: Number.isFinite(n) ? Math.max(0, n) : 0 });
                }}
              />
              <span className="text-sm text-muted-foreground">linhas ou menos</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Vale para toda operadora que não tiver um número próprio abaixo.
            </p>
          </div>

          {supplierId ? (
            <div className="space-y-2 border-t pt-3">
              <button
                type="button"
                className="flex w-full items-center gap-2 text-left text-sm font-medium"
                onClick={() => setAberto((v) => !v)}
              >
                <TriangleAlert className="h-4 w-4 text-amber-500" />
                Mínimo diferente por operadora
                <span className="ml-auto text-xs text-muted-foreground">
                  {aberto ? "ocultar" : plural(doFornecedor.length, "operadora")}
                </span>
              </button>

              {aberto && (
                <div className="space-y-2">
                  {doFornecedor.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      {q.isPending
                        ? "Carregando as operadoras…"
                        : "Nenhuma operadora vinculada a este fornecedor ainda."}
                    </p>
                  )}
                  {doFornecedor.map((p) => {
                    const atual = porOperadora[p.carrier_id ?? ""] ?? "";
                    const pronto = /^\d+$/.test(atual.trim());
                    return (
                      <div
                        key={p.alert_key}
                        className="flex flex-wrap items-center gap-2 rounded border p-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{p.carrier_name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            hoje: {plural(p.estoque, "linha")}
                            {p.minimo_herdado ? " · usa o mínimo do fornecedor" : " · mínimo próprio"}
                          </p>
                        </div>
                        <Input
                          aria-label={`Mínimo de ${p.carrier_name}`}
                          type="number"
                          min={0}
                          max={100000}
                          inputMode="numeric"
                          className="w-20"
                          placeholder={String(p.minimo)}
                          value={atual}
                          onChange={(e) =>
                            setPorOperadora((v) => ({
                              ...v,
                              [p.carrier_id ?? ""]: e.target.value,
                            }))
                          }
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={salvarUm.isPending || !pronto}
                          onClick={() =>
                            salvarUm.mutate({
                              carrier_id: p.carrier_id!,
                              min_stock: Number(atual),
                            })
                          }
                        >
                          {salvarUm.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={p.nao_pedir ? "secondary" : "ghost"}
                          className="text-[11px]"
                          disabled={semPedido.isPending || !p.carrier_id || p.supplier_nao_pedir}
                          onClick={() =>
                            semPedido.mutate({
                              carrier_id: p.carrier_id,
                              no_new_orders: !p.nao_pedir,
                            })
                          }
                          title={
                            p.nao_pedir
                              ? "Esta linha voltou a ser comprada: avisar quando o estoque cair"
                              : "Não compramos mais esta linha: parar de avisar estoque baixo"
                          }
                        >
                          {p.supplier_nao_pedir ? (
                            <><BellOff className="mr-1 h-3.5 w-3.5" /> Bloqueado pelo fornecedor</>
                          ) : p.nao_pedir ? (
                            <>
                              <BellRing className="mr-1 h-3.5 w-3.5" /> Voltar a pedir
                            </>
                          ) : (
                            <>
                              <BellOff className="mr-1 h-3.5 w-3.5" /> Não pedir mais
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-muted-foreground">
                    Salvar aqui é imediato e vale só para esta operadora. Em branco mantém o
                    mínimo do fornecedor. <b>Não pedir mais</b> serve para linha que a CarBlock não
                    compra há tempos: ela para de aparecer como estoque zerado, mas os chips que
                    existem continuam contando normalmente.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Depois de salvar o fornecedor, abra de novo para definir um mínimo diferente por
              operadora.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
