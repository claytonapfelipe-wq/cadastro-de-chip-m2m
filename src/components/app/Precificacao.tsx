import { plural } from "@/lib/utils";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Coins, Save, Info } from "lucide-react";
import { toast } from "sonner";
import {
  priceChipsBulkFn,
  chipsSemValorFn,
  chipFinanceSummaryFn,
  chipOptionsFn,
} from "@/lib/api/chips.functions";
import { formatBRL } from "@/lib/reseller-calculator";
import { Spinner } from "@/components/app/Loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";

const centavos = (v: string) => Math.round(Number(v || 0) * 100);

/**
 * Precificação das linhas.
 *
 * Cada chip tem valor de compra e de venda próprios, mas ninguém preenche
 * 3.000 cadastros um por um. Aqui o administrador escolhe um recorte
 * (fornecedor, operadora, situação), aplica os valores de uma vez e depois
 * acerta as exceções no cadastro de cada linha.
 *
 * "Aplicar só onde está vazio" é o padrão: assim uma segunda passada não
 * apaga o que já foi ajustado à mão.
 */
export function PrecificacaoDeLinhas() {
  const qc = useQueryClient();
  const aplicar = useServerFn(priceChipsBulkFn);
  const semValorFn = useServerFn(chipsSemValorFn);
  const resumoFn = useServerFn(chipFinanceSummaryFn);
  const opcoesFn = useServerFn(chipOptionsFn);

  const semValor = useQuery({ queryKey: ["chips-sem-valor"], queryFn: () => semValorFn({}) });
  const resumo = useQuery({ queryKey: ["chip-finance"], queryFn: () => resumoFn({}) });
  const opcoes = useQuery({ queryKey: ["chip-options"], queryFn: () => opcoesFn({}) });

  const [f, setF] = useState({
    supplier_id: "",
    carrier_id: "",
    status: "",
    cost: "",
    sale: "",
    apenasSemValor: true,
  });

  const m = useMutation({
    mutationFn: () =>
      aplicar({
        data: {
          supplier_id: f.supplier_id || null,
          carrier_id: f.carrier_id || null,
          status: f.status || null,
          cost_cents: f.cost ? centavos(f.cost) : null,
          sale_cents: f.sale ? centavos(f.sale) : null,
          apenas_sem_valor: f.apenasSemValor,
        },
      }),
    onSuccess: (r) => {
      toast.success(
        r.linhas === 0
          ? "Nenhuma linha entrou no filtro. Confira o recorte escolhido."
          : `Valores aplicados em ${plural(r.linhas, "linha")}.`,
      );
      qc.invalidateQueries({ queryKey: ["chips-sem-valor"] });
      qc.invalidateQueries({ queryKey: ["chip-finance"] });
      qc.invalidateQueries({ queryKey: ["chips"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const podeAplicar = (f.cost || f.sale) && !m.isPending;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="h-4 w-4" /> Custos e venda das linhas
          </CardTitle>
          <CardDescription>
            Cada linha tem o seu valor de compra e de venda. Escolha um recorte, aplique em
            massa e depois acerte as exceções abrindo o chip.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {semValor.data && (
            <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3">
              {[
                { n: semValor.data.total, l: "linhas na base" },
                { n: semValor.data.sem_custo, l: "sem valor de compra" },
                { n: semValor.data.sem_venda, l: "sem valor de venda" },
              ].map(({ n, l }) => (
                <div key={l} className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">{n}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Fornecedor</Label>
              <select
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={f.supplier_id}
                onChange={(e) => setF({ ...f, supplier_id: e.target.value })}
              >
                <option value="">Todos</option>
                {(opcoes.data?.suppliers ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Operadora</Label>
              <select
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={f.carrier_id}
                onChange={(e) => setF({ ...f, carrier_id: e.target.value })}
              >
                <option value="">Todas</option>
                {(opcoes.data?.carriers ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Situação</Label>
              <select
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value })}
              >
                <option value="">Todas</option>
                <option value="ativo">Ativos</option>
                <option value="aguardando_ativacao">Aguardando ativação</option>
                <option value="cancelado">Cancelados</option>
                <option value="inativo">Inativos</option>
                <option value="em_cancelamento">Em cancelamento</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="bulk-cost">Valor de compra (R$)</Label>
              <Input
                id="bulk-cost"
                type="number"
                min={0}
                step="0.01"
                placeholder="quanto a CarBlock paga"
                value={f.cost}
                onChange={(e) => setF({ ...f, cost: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="bulk-sale">Valor de venda (R$)</Label>
              <Input
                id="bulk-sale"
                type="number"
                min={0}
                step="0.01"
                placeholder="quanto o cliente paga"
                value={f.sale}
                onChange={(e) => setF({ ...f, sale: e.target.value })}
              />
            </div>
          </div>

          <label className="flex items-start gap-2 rounded-lg border bg-accent/40 p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={f.apenasSemValor}
              onChange={(e) => setF({ ...f, apenasSemValor: e.target.checked })}
            />
            <span>
              <strong>Aplicar só onde está vazio</strong>
              <span className="block text-xs text-muted-foreground">
                Recomendado: numa segunda passada não sobrescreve o valor que você já ajustou
                linha por linha.
              </span>
            </span>
          </label>

          {!f.apenasSemValor && (
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Atenção: vai substituir o valor de <strong>todas</strong> as linhas que entrarem no
              recorte escolhido.
            </p>
          )}

          <Button onClick={() => m.mutate()} disabled={!podeAplicar}>
            <Save className="mr-1.5 h-4 w-4" />
            {m.isPending ? "Aplicando…" : "Aplicar nos chips do filtro"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quanto já está precificado</CardTitle>
          <CardDescription>
            Custo, venda e lucro somados. Linhas sem valor ficam de fora da soma.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {resumo.isPending ? (
            <Spinner label="Calculando…" />
          ) : resumo.data ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { l: "Custo total", v: resumo.data.custo_total_cents },
                  { l: "Venda total", v: resumo.data.venda_total_cents },
                  { l: "Lucro", v: resumo.data.lucro_total_cents },
                ].map(({ l, v }) => (
                  <div key={l} className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">{l}</div>
                    <div className="text-xl font-bold tabular-nums">{formatBRL(v)}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="secondary">{resumo.data.ativos} ativos</Badge>
                <Badge variant="secondary">{resumo.data.cancelados} cancelados</Badge>
                <Badge variant="outline">
                  taxa de cancelamento {formatBRL(resumo.data.taxa_cancelamento_cents)}
                </Badge>
                <Badge variant="outline">{resumo.data.substituicoes} substituições</Badge>
              </div>
              {resumo.data.por_operadora.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Por operadora
                  </p>
                  {resumo.data.por_operadora.slice(0, 8).map((o) => (
                    <div
                      key={o.operadora}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs"
                    >
                      <span className="font-medium">{o.operadora}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {o.qtd} chips · custo {formatBRL(o.custo_cents)} · venda{" "}
                        {formatBRL(o.venda_cents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
