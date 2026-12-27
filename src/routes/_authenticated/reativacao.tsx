import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { RotateCcw, Search, Trash2, Undo2, Clock } from "lucide-react";
import { Spinner } from "@/components/app/Loading";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
import { ChipActionDialog, ChipDiscardDialog } from "@/components/app/ChipDialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { linhasParaReativarFn, type LinhaReativavel } from "@/lib/api/reativacao.functions";
import type { ChipRow } from "@/lib/chip-rules";
import { listSuppliersFn } from "@/lib/api/suppliers.functions";
import { reais } from "@/lib/dashboard-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { LineHistory } from "@/components/app/LineHistory";
import { plural } from "@/lib/utils";

/**
 * Aba de Reativação (pedido do dono, 15/12/2026).
 *
 * Toda linha cancelada fica aqui até sair por um dos dois caminhos:
 *   - voltar a funcionar (reativação concluída, com R$ 15,00 da operadora)
 *   - ir para descarte (sai daqui e sai dos ativos de vez)
 *
 * Linha substituída não aparece: ela foi trocada por outra na hora do
 * cancelamento, então não é caso de reativar.
 */
export const Route = createFileRoute("/_authenticated/reativacao")({
  validateSearch: (v: Record<string, unknown>): { iccid?: string } =>
    typeof v["iccid"] === "string" ? { iccid: v["iccid"].slice(0,100) } : {},
  component: QuadroReativacao,
  pendingComponent: () => <Spinner label="Carregando linhas canceladas…" />,
  head: () => ({
    meta: [
      { title: "Reativação | CarBlock Chips M2M" },
      {
        name: "description",
        content: "Linhas canceladas disponíveis para reativar ou descartar.",
      },
      { property: "og:title", content: "Reativação | CarBlock Chips M2M" },
    ],
  }),
});

/**
 * O diálogo de ação do chip espera a linha inteira. A aba de reativação traz
 * só o que mostra na tela, então completamos com o que o diálogo precisa:
 * o ICCID e a revisão (para o banco recusar duas pessoas na mesma linha).
 */
function paraChipRow(l: LinhaReativavel): ChipRow {
  return {
    id: l.id,
    msisdn: l.msisdn,
    iccid: l.iccid,
    imei: l.imei,
    carrier_id: "",
    supplier_id: "",
    carrier_name: l.operadora,
    supplier_name: l.fornecedor,
    purchase_date: null,
    activation_date: null,
    activation_deadline: null,
    reactivation_requested_at: l.reactivation_requested_at,
    cancellation_sent_at: null,
    cancellation_effective_at: l.cancellation_effective_at,
    status: l.status,
    notes: null,
    revision: l.revision,
    client_id: null,
    vehicle_model: null,
    vehicle_plate: null,
    cost_cents: l.cost_cents,
    sale_cents: l.sale_cents,
  };
}

function QuadroReativacao() {
  const { iccid } = Route.useSearch();
  return <ReativacaoPage key={iccid} inicial={iccid ?? ""} />;
}

export function ReativacaoPage({ inicial = "" }: { inicial?: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const lista = useServerFn(linhasParaReativarFn);
  const fornecedores = useServerFn(listSuppliersFn);
  const [q, setQ] = useState(inicial);
  const [supplier, setSupplier] = useState("");
  const [page, setPage] = useState(0);
  const [acao, setAcao] = useState<{ chip: LinhaReativavel; action: "chip_reativacao_solicitada" | "chip_reativado" } | null>(null);
  const [descartar, setDescartar] = useState<LinhaReativavel | null>(null);

  const d = useQuery({
    queryKey: ["reativacao", q, supplier, page],
    queryFn: () => lista({ data: { q, supplier: supplier || null, page } }),
    refetchInterval: 60_000,
  });
  const sup = useQuery({ queryKey: ["fornecedores"], queryFn: () => fornecedores() });

  const recarregar = () => {
    atualizarIndicadoresDeChips(qc);
    void qc.invalidateQueries({ queryKey: ["dashboard-geral"] });
    void router.invalidate();
  };

  const c = d.data?.counts;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Operação"
        titulo="Reativação"
        descricao="Até 72 horas comerciais, de segunda a sexta, das 8h às 18h de São Paulo, exceto feriados cadastrados. Confira diariamente com a operadora."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Disponíveis para reativar", valor: c?.disponiveis ?? 0, cls: "text-primary" },
          { label: "Reativação já pedida", valor: c?.pedidas ?? 0, cls: "text-amber-700 dark:text-amber-400" },
          { label: "Total na aba", valor: d.data?.total ?? 0, cls: "" },
          { label: "Custo de reativar tudo", valor: reais(d.data?.custo_reativar_cents ?? 0), cls: "text-muted-foreground" },
        ].map(({ label, valor, cls }) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className={"mt-2 text-2xl font-bold tabular-nums " + cls}>{valor}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reab-busca">Buscar linha, ICCID, IMEI ou cliente</Label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="reab-busca"
                  className="pl-9"
                  placeholder="Digite parte do número"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(0);
                  }}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Fornecedor</Label>
              <Select
                value={supplier || "todos"}
                onValueChange={(v) => {
                  setSupplier(v === "todos" ? "" : v);
                  setPage(0);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {(sup.data?.suppliers ?? []).map((s: { id: string; company_name: string }) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.company_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {d.isPending ? (
        <Spinner label="Carregando linhas canceladas…" />
      ) : d.isError ? (
        <p className="text-sm text-destructive">
          Não foi possível carregar.{" "}
          <Button size="sm" variant="outline" onClick={() => d.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : !d.data.rows.length ? (
        <Card>
          <CardContent className="py-14 text-center">
            <RotateCcw className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="font-semibold">Nenhuma linha para reativar</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Quando uma linha for cancelada, ela aparece aqui até ser reativada ou descartada.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {d.data.rows.map((l) => (
            <Card key={l.id} className={l.pedido_feito ? "border-amber-300/70 dark:border-amber-900/50" : ""}>
              <CardContent className="flex flex-wrap items-start gap-3 p-4">
                <span className="rounded-xl bg-muted p-2">
                  <RotateCcw className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold tabular-nums">{l.msisdn ?? "sem linha"}</span>
                    {l.pedido_feito ? (
                      <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-200">
                        Reativação pedida
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Cancelada</Badge>
                    )}
                    {l.exit_kind === "cancelamento" && l.cancellation_fee_cents > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {reais(l.cancellation_fee_cents)} de cancelamento
                      </span>
                    )}
                    {l.reactivation_fee_cents > 0 && (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400">
                        {reais(l.reactivation_fee_cents)} de reativação
                      </span>
                    )}
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    ICCID <LineHistory line={l} />
                    {l.imei ? ` · IMEI ${l.imei}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {l.operadora} · {l.fornecedor}
                    {l.ultimo_cliente && " · Cliente vinculado · " + l.ultimo_cliente}
                    {l.revendedor && " · Revendedor vinculado · " + l.revendedor}
                    {!l.ultimo_cliente && !l.revendedor && " · Sem vínculo"}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      cancelada em {formatDateTimeBR(l.cancellation_effective_at)}
                    </span>
                    <span>
                      há {plural(l.dias_cancelado, "dia", "dias")}
                    </span>
                    {l.pedido_feito && l.reactivation_requested_at && (
                      <span>Pedido em {formatDateTimeBR(l.reactivation_requested_at)}</span>
                    )}
                  </p>
                  <p className="mt-1 text-xs">
                    Custo cadastrado {l.cost_cents == null ? "pendente" : reais(l.cost_cents)} · Mensalidade cadastrada {l.sale_cents ? reais(l.sale_cents) : "pendente"}
                  </p>
                  {l.pedido_feito && l.prazo_reativacao && (
                    <p className="mt-2 text-sm font-semibold">
                      {Date.parse(l.prazo_reativacao) <= Date.now() ? "Prazo vencido em " : "Prazo até "}
                      {formatDateTimeBR(l.prazo_reativacao)}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {!l.pedido_feito && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAcao({ chip: l, action: "chip_reativacao_solicitada" })}
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" /> Pedir reativação
                    </Button>
                  )}
                  <Button size="sm" disabled={!l.pedido_feito} onClick={() => setAcao({ chip: l, action: "chip_reativado" })}>
                    <Undo2 className="mr-1.5 h-4 w-4" /> Confirmar reativação
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setDescartar(l)}
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" /> Descartar
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}

          {(d.data.total ?? 0) > 25 && (
            <div className="flex items-center justify-between pt-1">
              <Button
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => setPage((p) => p - 1)}
              >
                Anterior
              </Button>
              <span className="text-xs text-muted-foreground">
                {plural(d.data.total, "linha", "linhas")} · página {page + 1}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={(page + 1) * 25 >= d.data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Próxima
              </Button>
            </div>
          )}
        </div>
      )}

      {acao && (
        <ChipActionDialog
          chip={paraChipRow(acao.chip)}
          action={acao.action}
          onClose={() => setAcao(null)}
          onSaved={recarregar}
        />
      )}
      {descartar && (
        <ChipDiscardDialog
          chip={paraChipRow(descartar)}
          onClose={() => setDescartar(null)}
          onSaved={recarregar}
        />
      )}
    </div>
  );
}
