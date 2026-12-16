import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TrendingUp, Eye, Check, Info, History } from "lucide-react";
import { toast } from "sonner";
import {
  priceRaisePreviewFn,
  priceRaiseApplyFn,
  chipPriceHistoryFn,
  chipOptionsFn,
} from "@/lib/api/chips.functions";
import { formatBRL } from "@/lib/reseller-calculator";
import { plural } from "@/lib/utils";
import { Spinner } from "@/components/app/Loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

const centavos = (v: string) => Math.round(Number(v || 0) * 100);

type Onde = "custo" | "venda" | "ambos";

/**
 * Reajuste em massa das linhas.
 *
 * Diferente de "Custos e venda das linhas", aqui o valor NÃO é zerado: parte
 * do que a linha já tem e aplica um percentual (ou troca por um valor novo).
 *
 * O caminho é sempre prévia -> conferir -> aplicar, porque um reajuste de
 * fornecedor mexe em milhares de linhas de uma vez e não tem como desfazer
 * na mão depois. A prévia usa a mesma função do banco que a aplicação, então
 * o número que aparece é exatamente o que vai ser gravado.
 */
export function ReajusteDePrecos() {
  const qc = useQueryClient();
  const previaFn = useServerFn(priceRaisePreviewFn);
  const aplicarFn = useServerFn(priceRaiseApplyFn);
  const opcoesFn = useServerFn(chipOptionsFn);

  const opcoes = useQuery({ queryKey: ["chip-options"], queryFn: () => opcoesFn({}) });

  const [f, setF] = useState({
    supplier_id: "",
    carrier_id: "",
    status: "",
    onde: "custo" as Onde,
    modo: "percentual" as "percentual" | "fixo",
    percentual: "",
    valor: "",
    soOnde: "",
    motivo: "",
  });
  const [conferido, setConferido] = useState(false);

  // o recorte enviado ao banco; a prévia e a aplicação usam o MESMO objeto
  const recorte = () => ({
    supplier_id: f.supplier_id || null,
    carrier_id: f.carrier_id || null,
    status: f.status || null,
    onde: f.onde,
    modo: f.modo,
    percentual: f.modo === "percentual" ? f.percentual : null,
    valor_cents: f.modo === "fixo" ? centavos(f.valor) : null,
    so_onde_cents: f.soOnde ? centavos(f.soOnde) : null,
    motivo: f.motivo || null,
  });

  const podeConferir =
    f.modo === "percentual" ? f.percentual !== "" && Number(f.percentual) !== 0 : f.valor !== "";

  const previa = useMutation({
    mutationFn: () => previaFn({ data: recorte() }),
    onSuccess: () => setConferido(false),
    onError: (e: Error) => toast.error(e.message),
  });

  const aplicar = useMutation({
    mutationFn: () => aplicarFn({ data: recorte() }),
    onSuccess: (r) => {
      toast.success(`${plural(r.linhas, "linha reajustada", "linhas reajustadas")}.`);
      qc.invalidateQueries({ queryKey: ["chips"] });
      qc.invalidateQueries({ queryKey: ["chip-finance"] });
      qc.invalidateQueries({ queryKey: ["chips-sem-valor"] });
      previa.reset();
      setConferido(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const p = previa.data;
  const semMudanca = p && p.linhas_a_mudar === 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4" /> Reajuste em massa
          </CardTitle>
          <CardDescription>
            Aplica um percentual (ou um valor novo) por cima do que a linha já custa. Serve para
            repassar reajuste de fornecedor: escolha a operadora, veja o impacto e só então aplique.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Fornecedor</Label>
              <select
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={f.supplier_id}
                onChange={(e) => {
                  setF({ ...f, supplier_id: e.target.value });
                  previa.reset();
                }}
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
                onChange={(e) => {
                  setF({ ...f, carrier_id: e.target.value });
                  previa.reset();
                }}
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
                onChange={(e) => {
                  setF({ ...f, status: e.target.value });
                  previa.reset();
                }}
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

          <div className="space-y-1">
            <Label>O que vai ser reajustado</Label>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["custo", "Só o custo (o que pagamos)"],
                  ["venda", "Só a venda (o que cobramos)"],
                  ["ambos", "Custo e venda"],
                ] as [Onde, string][]
              ).map(([v, txt]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setF({ ...f, onde: v });
                    previa.reset();
                  }}
                  className={`rounded-lg border px-3 py-2 text-sm transition ${
                    f.onde === v ? "border-primary bg-primary/10 font-medium" : "hover:bg-accent"
                  }`}
                >
                  {txt}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Como</Label>
              <select
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={f.modo}
                onChange={(e) => {
                  setF({ ...f, modo: e.target.value as "percentual" | "fixo" });
                  previa.reset();
                }}
              >
                <option value="percentual">Percentual sobre o valor atual</option>
                <option value="fixo">Valor fixo (todo mundo igual)</option>
              </select>
            </div>
            {f.modo === "percentual" ? (
              <div className="space-y-1">
                <Label htmlFor="pct">Percentual (%)</Label>
                <Input
                  id="pct"
                  type="number"
                  step="0.01"
                  placeholder="ex.: 10 para +10%"
                  value={f.percentual}
                  onChange={(e) => {
                    setF({ ...f, percentual: e.target.value });
                    previa.reset();
                  }}
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="fixo">Novo valor (R$)</Label>
                <Input
                  id="fixo"
                  type="number"
                  min={0}
                  step="0.01"
                  value={f.valor}
                  onChange={(e) => {
                    setF({ ...f, valor: e.target.value });
                    previa.reset();
                  }}
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="so">Reajustar só quem está em (R$)</Label>
              <Input
                id="so"
                type="number"
                min={0}
                step="0.01"
                placeholder="deixe vazio para todos do recorte"
                value={f.soOnde}
                onChange={(e) => {
                  setF({ ...f, soOnde: e.target.value });
                  previa.reset();
                }}
              />
              <p className="text-xs text-muted-foreground">
                Protege preço negociado: só mexe em quem está exatamente com esse valor.
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="motivo">Motivo (fica no histórico)</Label>
              <Input
                id="motivo"
                placeholder="ex.: reajuste 1NCE dez/2026"
                value={f.motivo}
                onChange={(e) => setF({ ...f, motivo: e.target.value })}
              />
            </div>
          </div>

          <Button
            variant="outline"
            onClick={() => previa.mutate()}
            disabled={!podeConferir || previa.isPending}
          >
            <Eye className="mr-1.5 h-4 w-4" />
            {previa.isPending ? "Calculando…" : "Ver o que vai mudar"}
          </Button>
        </CardContent>
      </Card>

      {previa.isPending && <Spinner label="Calculando o impacto…" />}

      {p && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Info className="h-4 w-4" /> Confira antes de aplicar
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {semMudanca ? (
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                Nenhuma linha mudaria com esse recorte. Confira a operadora e o valor de partida.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <div className="text-2xl font-bold tabular-nums">{p.linhas_a_mudar}</div>
                    <div className="text-xs text-muted-foreground">
                      linhas vão mudar (de {p.linhas_no_recorte} no recorte)
                    </div>
                  </div>
                  {f.onde !== "venda" && (
                    <div className="rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">Custo por mês</div>
                      <div className="font-semibold tabular-nums">
                        {formatBRL(p.custo_atual_cents)} → {formatBRL(p.custo_novo_cents)}
                      </div>
                      <div className="text-xs font-medium text-amber-700">
                        {p.custo_novo_cents >= p.custo_atual_cents ? "+" : ""}
                        {formatBRL(p.custo_novo_cents - p.custo_atual_cents)}
                      </div>
                    </div>
                  )}
                  {f.onde !== "custo" && (
                    <div className="rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">Venda por mês</div>
                      <div className="font-semibold tabular-nums">
                        {formatBRL(p.venda_atual_cents)} → {formatBRL(p.venda_novo_cents)}
                      </div>
                      <div className="text-xs font-medium text-emerald-700">
                        {p.venda_novo_cents >= p.venda_atual_cents ? "+" : ""}
                        {formatBRL(p.venda_novo_cents - p.venda_atual_cents)}
                      </div>
                    </div>
                  )}
                </div>

                {p.sem_valor_para_percentual > 0 && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                    {plural(
                      p.sem_valor_para_percentual,
                      "linha está sem valor e vai ficar de fora",
                      "linhas estão sem valor e vão ficar de fora",
                    )}{" "}
                    — percentual precisa de um valor de partida.
                  </p>
                )}

                {p.amostra.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-1.5">ICCID</th>
                          <th className="py-1.5">Operadora</th>
                          {f.onde !== "venda" && <th className="py-1.5 text-right">Custo</th>}
                          {f.onde !== "custo" && <th className="py-1.5 text-right">Venda</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {p.amostra.map((a) => (
                          <tr key={a.iccid} className="border-b last:border-0">
                            <td className="py-1.5 font-mono text-xs">{a.iccid}</td>
                            <td className="py-1.5 text-xs">{a.operadora}</td>
                            {f.onde !== "venda" && (
                              <td className="py-1.5 text-right tabular-nums">
                                {a.cost_cents == null ? "—" : formatBRL(a.cost_cents)}
                                {a.novo_custo != null && (
                                  <>
                                    {" → "}
                                    <strong>{formatBRL(a.novo_custo)}</strong>
                                  </>
                                )}
                              </td>
                            )}
                            {f.onde !== "custo" && (
                              <td className="py-1.5 text-right tabular-nums">
                                {a.sale_cents == null ? "—" : formatBRL(a.sale_cents)}
                                {a.nova_venda != null && (
                                  <>
                                    {" → "}
                                    <strong>{formatBRL(a.nova_venda)}</strong>
                                  </>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Mostrando as primeiras {p.amostra.length} de {p.linhas_a_mudar}.
                    </p>
                  </div>
                )}

                <label className="flex items-start gap-2 rounded-lg border bg-accent/40 p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={conferido}
                    onChange={(e) => setConferido(e.target.checked)}
                  />
                  <span>
                    <strong>Conferi os valores acima</strong>
                    <span className="block text-xs text-muted-foreground">
                      São {plural(p.linhas_a_mudar, "linha", "linhas")} e o novo preço fica gravado no
                      histórico de cada uma.
                    </span>
                  </span>
                </label>

                <Button onClick={() => aplicar.mutate()} disabled={!conferido || aplicar.isPending}>
                  <Check className="mr-1.5 h-4 w-4" />
                  {aplicar.isPending ? "Aplicando…" : `Aplicar em ${p.linhas_a_mudar} linhas`}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <HistoricoDeReajustes />
    </div>
  );
}

/** Últimos reajustes aplicados, para o dono saber quando cada preço mudou. */
function HistoricoDeReajustes() {
  const histFn = useServerFn(chipPriceHistoryFn);
  const q = useQuery({ queryKey: ["chip-price-history"], queryFn: () => histFn({ data: { limit: 20 } }) });
  const linhas = q.data ?? [];
  if (!q.data || linhas.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" /> Últimos reajustes
        </CardTitle>
        <CardDescription>Cada linha guarda de quanto para quanto mudou.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5">Quando</th>
                <th className="py-1.5">ICCID</th>
                <th className="py-1.5">Campo</th>
                <th className="py-1.5 text-right">De</th>
                <th className="py-1.5 text-right">Para</th>
                <th className="py-1.5">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((h) => (
                <tr key={h.id} className="border-b last:border-0">
                  <td className="py-1.5 text-xs">
                    {new Date(h.created_at).toLocaleString("pt-BR")}
                  </td>
                  <td className="py-1.5 font-mono text-xs">{h.iccid ?? "—"}</td>
                  <td className="py-1.5 text-xs">{h.campo}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {h.de_cents == null ? "—" : formatBRL(h.de_cents)}
                  </td>
                  <td className="py-1.5 text-right font-medium tabular-nums">
                    {formatBRL(h.para_cents)}
                  </td>
                  <td className="py-1.5 text-xs text-muted-foreground">
                    {h.modo === "percentual" ? `${h.percentual}%` : "valor fixo"}
                    {h.motivo ? ` · ${h.motivo}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
