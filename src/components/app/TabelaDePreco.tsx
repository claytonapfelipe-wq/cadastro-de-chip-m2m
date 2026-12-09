import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Save, Table2, Plus, Package, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  getPriceTableFn,
  savePriceTableFn,
  listServiceCatalogFn,
  saveServiceItemFn,
} from "@/lib/api/settings.functions";
import { BAND_LABELS } from "@/lib/reseller-calculator";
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

type Tabela = {
  band_cents: number[];
  band_through: (number | null)[];
  minimum_cents: number;
  chip_unit_cents: number;
  chip_cost_cents: number;
  cancellation_fee_cents: number;
  base_vehicles: number;
  base_cents: number;
  revision: number;
};

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
const centavos = (v: string) => Math.round(Number(v || 0) * 100);

/**
 * Tabela de preço da empresa.
 *
 * É a base do cálculo: quantos veículos e quanto cada faixa vale. O
 * administrador edita campo por campo; todo revendedor novo nasce com estes
 * valores e cada um pode depois ter os seus (contrato antigo).
 */
export function TabelaDePreco() {
  const qc = useQueryClient();
  const ler = useServerFn(getPriceTableFn);
  const salvar = useServerFn(savePriceTableFn);
  const catalogoFn = useServerFn(listServiceCatalogFn);
  const salvarItem = useServerFn(saveServiceItemFn);

  const q = useQuery({ queryKey: ["tabela-preco"], queryFn: () => ler({}) });
  const catalogo = useQuery({ queryKey: ["catalogo-servicos"], queryFn: () => catalogoFn({}) });

  const [f, setF] = useState<Tabela | null>(null);
  const tabela = f ?? (q.data as unknown as Tabela | undefined) ?? null;

  const m = useMutation({
    mutationFn: (dados: Tabela) => salvar({ data: dados }),
    onSuccess: () => {
      toast.success("Tabela de preço salva. Os novos cálculos já usam estes valores.");
      qc.invalidateQueries({ queryKey: ["tabela-preco"] });
      setF(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [novo, setNovo] = useState({ name: "", category: "servico", value: "" });
  const mItem = useMutation({
    mutationFn: () =>
      salvarItem({
        data: {
          name: novo.name,
          category: novo.category,
          default_cents: centavos(novo.value),
          charge_kind: "mensal",
          active: true,
        },
      }),
    onSuccess: () => {
      toast.success("Serviço adicionado ao catálogo.");
      setNovo({ name: "", category: "servico", value: "" });
      qc.invalidateQueries({ queryKey: ["catalogo-servicos"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (q.isPending || !tabela) return <Spinner label="Carregando a tabela…" />;
  if (q.isError)
    return <p className="text-sm text-destructive">Não foi possível carregar a tabela de preço.</p>;

  const set = (campo: keyof Tabela, valor: number) =>
    setF({ ...tabela, [campo]: valor });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Table2 className="h-4 w-4" /> Tabela de preço da empresa
          </CardTitle>
          <CardDescription>
            Esta é a base do cálculo: o sistema soma a partir dela. O valor de cada faixa é
            por veículo, e o cálculo é progressivo — cada faixa cobra só os veículos que estão
            nela, então crescer nunca reduz o valor.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Veículos — valor por veículo em cada faixa
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {BAND_LABELS.map((rotulo, i) => (
                <div key={rotulo} className="space-y-1">
                  <Label htmlFor={`tp-band-${i}`}>{rotulo}</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-sm text-muted-foreground">R$</span>
                    <Input
                      id={`tp-band-${i}`}
                      type="number"
                      min={0}
                      step="0.01"
                      value={reais(tabela.band_cents[i] ?? 0)}
                      onChange={(e) => {
                        const copia = [...tabela.band_cents];
                        copia[i] = centavos(e.target.value);
                        setF({ ...tabela, band_cents: copia });
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="tp-min">Mensalidade mínima</Label>
              <Input
                id="tp-min"
                type="number"
                min={0}
                step="0.01"
                value={reais(tabela.minimum_cents)}
                onChange={(e) => set("minimum_cents", centavos(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tp-chip">Valor do chip M2M</Label>
              <Input
                id="tp-chip"
                type="number"
                min={0}
                step="0.01"
                value={reais(tabela.chip_unit_cents)}
                onChange={(e) => set("chip_unit_cents", centavos(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tp-cancel">Taxa de cancelamento</Label>
              <Input
                id="tp-cancel"
                type="number"
                min={0}
                step="0.01"
                value={reais(tabela.cancellation_fee_cents)}
                onChange={(e) => set("cancellation_fee_cents", centavos(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Cobrada pela operadora a cada cancelamento. Substituição de linha não cobra.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={() => m.mutate(tabela)} disabled={m.isPending}>
              <Save className="mr-1.5 h-4 w-4" /> {m.isPending ? "Salvando…" : "Salvar tabela"}
            </Button>
            {f && (
              <Button variant="ghost" onClick={() => setF(null)}>
                Desfazer alterações
              </Button>
            )}
            <span className="text-xs text-muted-foreground">versão {tabela.revision}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4" /> Serviços e módulos
          </CardTitle>
          <CardDescription>
            O que a CarBlock cobra à parte dos veículos. Cada revendedor pode ter o seu valor;
            aqui fica o padrão de onde os novos começam.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {catalogo.isPending ? (
            <Spinner label="Carregando…" />
          ) : (
            <div className="space-y-1">
              {(catalogo.data ?? []).map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    {s.category === "modulo" ? (
                      <Package className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Wrench className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="font-medium">{s.name}</span>
                    <Badge variant="outline">
                      {s.category === "modulo" ? "módulo" : "serviço"}
                    </Badge>
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    R$ {reais(s.default_cents)} / {s.charge_kind === "mensal" ? "mês" : "unidade"}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <Input
              placeholder="Nome do serviço"
              value={novo.name}
              maxLength={60}
              onChange={(e) => setNovo({ ...novo, name: e.target.value })}
            />
            <select
              className="h-10 rounded-md border bg-background px-3 text-sm"
              value={novo.category}
              onChange={(e) => setNovo({ ...novo, category: e.target.value })}
            >
              <option value="modulo">Módulo</option>
              <option value="servico">Serviço</option>
              <option value="outro">Outro</option>
            </select>
            <Input
              type="number"
              min={0}
              step="0.01"
              placeholder="valor"
              value={novo.value}
              onChange={(e) => setNovo({ ...novo, value: e.target.value })}
            />
            <Button
              variant="outline"
              onClick={() => mItem.mutate()}
              disabled={mItem.isPending || novo.name.trim().length < 2}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Adicionar
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
