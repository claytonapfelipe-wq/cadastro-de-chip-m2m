import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Save, Table2, Plus, Package, Wrench, Pencil, Eye, EyeOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  getPriceTableFn,
  savePriceTableFn,
  listServiceCatalogFn,
  saveServiceItemFn,
  deleteServiceItemFn,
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
  /** Cobrança da operadora por linha reativada (pedido do dono: R$ 10,00). */
  reactivation_fee_cents: number;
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
  const excluirItem = useServerFn(deleteServiceItemFn);

  const q = useQuery({ queryKey: ["tabela-preco"], queryFn: () => ler({}) });
  const catalogo = useQuery({ queryKey: ["catalogo-servicos"], queryFn: () => catalogoFn({}) });

  const [f, setF] = useState<Tabela | null>(null);
  const tabela = f ?? (q.data as unknown as Tabela | undefined) ?? null;

  const m = useMutation({
    mutationFn: (dados: Tabela) => salvar({ data: dados }),
    onSuccess: () => {
      saveFeedback.success("Tabela de preço salva. Os novos cálculos já usam estes valores.");
      qc.invalidateQueries({ queryKey: ["tabela-preco"] });
      setF(null);
    },
    onError: (e: Error) => saveFeedback.error(e),
  });

  const [novo, setNovo] = useState({ name: "", category: "servico", value: "" });
  // Editar um item do catálogo: o banco já sabia (save_service_item aceita id),
  // faltava o botão na tela.
  const [editando, setEditando] = useState<{
    id: string;
    name: string;
    category: string;
    value: string;
  } | null>(null);
  const mItem = useMutation({
    mutationFn: (dados: {
      id?: string;
      name: string;
      category: string;
      default_cents: number;
      active: boolean;
    }) =>
      salvarItem({
        data: { ...dados, charge_kind: "mensal" },
      }),
    onSuccess: (_r, dados) => {
      saveFeedback.success(dados.id ? "Serviço atualizado." : "Serviço adicionado ao catálogo.");
      setNovo({ name: "", category: "servico", value: "" });
      setEditando(null);
      qc.invalidateQueries({ queryKey: ["catalogo-servicos"] });
    },
    onError: (e: Error) => saveFeedback.error(e),
  });

  const excluir = useMutation({
    mutationFn: (id: string) => excluirItem({ data: { id } }),
    onSuccess: () => {
      toast.success("Serviço excluído do catálogo.");
      qc.invalidateQueries({ queryKey: ["catalogo-servicos"] });
    },
    onError: (e: Error) =>
      toast.error(
        e.message.includes("em uso")
          ? "Este serviço está em uso no cadastro de um revendedor. Inative em vez de excluir."
          : e.message,
      ),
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
            <div className="space-y-1">
              <Label htmlFor="tp-reativ">Taxa de reativação</Label>
              <Input
                id="tp-reativ"
                type="number"
                min={0}
                step="0.01"
                value={reais(tabela.reactivation_fee_cents)}
                onChange={(e) => set("reactivation_fee_cents", centavos(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Cobrada pela operadora a cada linha religada. É diferente da taxa de cancelamento.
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
              {(catalogo.data ?? []).map((s) => {
                const emEdicao = editando?.id === s.id;
                return (
                  <div key={s.id} className="rounded-lg border p-2 text-sm">
                    {emEdicao ? (
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Input
                          aria-label="Nome"
                          value={editando.name}
                          maxLength={60}
                          onChange={(e) => setEditando({ ...editando, name: e.target.value })}
                        />
                        <select
                          aria-label="Tipo"
                          className="h-10 rounded-md border bg-background px-3 text-sm"
                          value={editando.category}
                          onChange={(e) => setEditando({ ...editando, category: e.target.value })}
                        >
                          <option value="modulo">Módulo</option>
                          <option value="servico">Serviço</option>
                          <option value="outro">Outro</option>
                        </select>
                        <Input
                          aria-label="Valor mensal"
                          type="number"
                          min={0}
                          step="0.01"
                          value={editando.value}
                          onChange={(e) => setEditando({ ...editando, value: e.target.value })}
                        />
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={mItem.isPending || editando.name.trim().length < 2}
                            onClick={() =>
                              mItem.mutate({
                                id: s.id,
                                name: editando.name.trim(),
                                category: editando.category,
                                default_cents: centavos(editando.value),
                                active: s.active,
                              })
                            }
                          >
                            <Save className="mr-1 h-3.5 w-3.5" /> Salvar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditando(null)}>
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2">
                          {s.category === "modulo" ? (
                            <Package className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <Wrench className="h-4 w-4 text-muted-foreground" />
                          )}
                          <span className={s.active ? "font-medium" : "font-medium line-through opacity-60"}>
                            {s.name}
                          </span>
                          <Badge variant="outline">
                            {s.category === "modulo" ? "módulo" : "serviço"}
                          </Badge>
                          {!s.active && <Badge variant="secondary">inativo</Badge>}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="tabular-nums text-muted-foreground">
                            R$ {reais(s.default_cents)} / {s.charge_kind === "mensal" ? "mês" : "unidade"}
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            title="Editar nome, tipo e valor"
                            onClick={() =>
                              setEditando({
                                id: s.id,
                                name: s.name,
                                category: s.category,
                                value: (s.default_cents / 100).toFixed(2),
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            title={s.active ? "Inativar: some dos novos cadastros" : "Reativar"}
                            disabled={mItem.isPending}
                            onClick={() =>
                              mItem.mutate({
                                id: s.id,
                                name: s.name,
                                category: s.category,
                                default_cents: s.default_cents,
                                active: !s.active,
                              })
                            }
                          >
                            {s.active ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-destructive"
                            title="Excluir do catálogo"
                            disabled={mItem.isPending}
                            onClick={() => {
                              if (!confirm(`Excluir "${s.name}" do catálogo?`)) return;
                              excluir.mutate(s.id);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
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
              onClick={() =>
                mItem.mutate({
                  name: novo.name.trim(),
                  category: novo.category,
                  default_cents: centavos(novo.value),
                  active: true,
                })
              }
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
