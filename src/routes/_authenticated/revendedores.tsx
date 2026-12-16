import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Cpu,
  Loader2,
  Plus,
  Save,
  Store,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { resellersFn, saveResellerFn } from "@/lib/api/resellers.functions";
import { InvoiceCyclePanel, InvoiceListPanel, ResellerInvoiceHistory } from "@/components/app/ResellerInvoices";
import { ResellerLinesDashboard, RelatorioMensal } from "@/components/app/ResellerMonthlyReport";
import {
  resellerDashboardFn,
  resellerDetailFn,
  addResellerMovementFn,
  setResellerChipsFn,
  saveResellerChargesFn,
  availableChipsFn,
  resellerChargesFn,
  resellerMovementsFn,
} from "@/lib/api/reseller-operations.functions";
import type { ResellerRow, ResellerDetail } from "@/lib/reseller-contracts";
import { currentCompetence, computeLateCharges, holderDescription } from "@/lib/reseller-contracts";
import {
  BAND_LABELS,
  DEFAULT_BAND_CENTS,
  MINIMUM_CENTS,
  MODULE_CATALOG,
  ADDITIONAL_SERVICES,
  formatBRL,
} from "@/lib/reseller-calculator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/revendedores")({
  head: () => ({
    meta: [
      { title: "Revendedores | CarBlock Chips M2M" },
      { name: "description", content: "Contratos, veículos, chips e faturamento de revendedores." },
    ],
  }),
  component: RevendedoresPage,
});

type Form = {
  id: string | null;
  revision: number;
  legal_name: string;
  trade_name: string;
  document: string;
  contact_name: string;
  phone: string;
  email: string;
  notes: string;
  active: boolean;
  band_cents: number[];
  minimum_cents: number;
  chip_unit_cents: number;
  base_vehicles: number;
  fine_percent: number;
  interest_percent_month: number;
};

const vazio: Form = {
  id: null,
  revision: 0,
  legal_name: "",
  trade_name: "",
  document: "",
  contact_name: "",
  phone: "",
  email: "",
  notes: "",
  active: true,
  band_cents: [...DEFAULT_BAND_CENTS],
  minimum_cents: MINIMUM_CENTS,
  chip_unit_cents: 0,
  base_vehicles: 0,
  fine_percent: 2,
  interest_percent_month: 1,
};

function deRow(r: ResellerRow): Form {
  return {
    id: r.id,
    revision: r.revision,
    legal_name: r.legal_name ?? "",
    trade_name: r.trade_name ?? "",
    document: r.document ?? "",
    contact_name: r.contact_name ?? "",
    phone: r.phone ?? "",
    email: r.email ?? "",
    notes: r.notes ?? "",
    active: r.active,
    band_cents:
      r.band_cents.length === 8 ? r.band_cents : [...DEFAULT_BAND_CENTS],
    minimum_cents: r.minimum_cents,
    chip_unit_cents: r.chip_unit_cents,
    base_vehicles: r.base_vehicles,
    fine_percent: r.fine_percent,
    interest_percent_month: r.interest_percent_month,
  };
}

function RevendedoresPage() {
  const qc = useQueryClient();
  const painel = useServerFn(resellerDashboardFn);
  const listar = useServerFn(resellersFn);
  const salvar = useServerFn(saveResellerFn);

  const dash = useQuery({ queryKey: ["reseller-dashboard"], queryFn: () => painel() });
  const q = useQuery({ queryKey: ["resellers"], queryFn: () => listar() });

  const [form, setForm] = useState<Form | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);
  // Sempre que o formulário abre (novo ou já cadastrado), a tela vai até ele.
  useEffect(() => {
    if (form) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [form?.id, form === null]);
  const [erro, setErro] = useState("");
  const [competence, setCompetence] = useState(currentCompetence());
  // revendedor escolhido no quadro de linhas, para o relatório mensal
  const [relatorio, setRelatorio] = useState<{ id: string; nome: string } | null>(null);

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["resellers"] });
    void qc.invalidateQueries({ queryKey: ["reseller-dashboard"] });
  };

  const m = useMutation({
    mutationFn: (f: Form) =>
      salvar({
        data: {
          id: f.id,
          revision: f.revision,
          data: {
            legal_name: f.legal_name,
            trade_name: f.trade_name,
            document: f.document,
            contact_name: f.contact_name,
            phone: f.phone,
            email: f.email,
            notes: f.notes,
            active: f.active,
            band_cents: f.band_cents,
            minimum_cents: f.minimum_cents,
            chip_unit_cents: f.chip_unit_cents,
            base_vehicles: f.base_vehicles,
            fine_percent: f.fine_percent,
            interest_percent_month: f.interest_percent_month,
          },
        },
      }),
    onSuccess: (res) => {
      setForm(null);
      setErro("");
      recarregar();
      void res;
    },
    onError: (e) => setErro(e.message),
  });

  const d = dash.data;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Cadastros"
        titulo="Revendedores"
        descricao="Cada revendedor tem as suas faixas de preço. A cobrança acompanha a contagem de veículos do mês, feita entre o dia 8 e o 15."
        acoes={
          <Button onClick={() => setForm({ ...vazio })}>
            <Plus className="mr-1 size-4" />
            Novo revendedor
          </Button>
        }
      />

      {/* O formulário abre aqui em cima, à vista. Antes ele nascia depois da
          lista inteira e a pessoa tinha de rolar até o fim para achar. */}
      {form && (
        <div ref={formRef}>
          <ResellerForm
            form={form}
            onChange={setForm}
            onClose={() => {
              setForm(null);
              setErro("");
            }}
            onSave={() => {
              setErro("");
              m.mutate(form);
            }}
            saving={m.isPending}
            error={erro}
            onChanged={recarregar}
            competence={competence}
            competenceOnChange={setCompetence}
          />
        </div>
      )}

      {/* Painel geral */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Store className="size-4" />
              Revendedores
            </div>
            <p className="mt-1 text-2xl font-bold">
              {d ? `${d.resellers_active}/${d.resellers_total}` : "—"}
            </p>
            <p className="text-xs text-muted-foreground">ativos / total</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Users className="size-4" />
              Veículos
            </div>
            <p className="mt-1 text-2xl font-bold">{d?.vehicles_total ?? "—"}</p>
            <p className="text-xs text-muted-foreground">somatório dos revendedores</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Cpu className="size-4" />
              Chips vinculados
            </div>
            <p className="mt-1 text-2xl font-bold">
              {d ? `${d.chips_active}/${d.chips_total}` : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {d ? `${d.chips_idle} sem uso` : "ativos / total"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Wallet className="size-4" />
              Apurado no mês
            </div>
            <p className="mt-1 text-2xl font-bold">
              {d ? formatBRL(d.amount_cents) : "—"}
            </p>
            <p className="text-xs text-muted-foreground">{d?.competence ?? ""}</p>
          </CardContent>
        </Card>
      </div>

      <ResellerLinesDashboard onPick={(id, nome) => setRelatorio({ id, nome })} />

      {relatorio && (
        <RelatorioMensal
          resellerId={relatorio.id}
          nome={relatorio.nome}
          competence={competence}
        />
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">Faturamento</h2>
        <div className="space-y-1">
          <Label htmlFor="comp-geral" className="text-xs">
            Competência
          </Label>
          <Input
            id="comp-geral"
            type="month"
            value={competence}
            onChange={(e) => setCompetence(e.target.value)}
            className="h-9 w-40"
          />
        </div>
      </div>

      <InvoiceCyclePanel competence={competence} />
      <InvoiceListPanel competence={competence} />

      {(dash.error || q.error) && (
        <Alert variant="destructive">
          <AlertDescription>{(dash.error ?? q.error)?.message}</AlertDescription>
        </Alert>
      )}

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-1 inline size-3 animate-spin" />
          Carregando revendedores…
        </p>
      ) : (q.data?.rows.length ?? 0) === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Nenhum revendedor cadastrado. Comece por <strong>Novo revendedor</strong>.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Revendedor</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Veículos</TableHead>
                <TableHead>Chips</TableHead>
                <TableHead>Mínimo</TableHead>
                <TableHead>Última contagem</TableHead>
                <TableHead>Apurado</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(q.data?.rows ?? []).map((r) => {
                const linha = d?.rows.find((x) => x.id === r.id);
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium">{r.trade_name ?? r.legal_name ?? r.name}</div>
                      {r.legal_name && r.trade_name && r.legal_name !== r.trade_name && (
                        <div className="text-xs text-muted-foreground">{r.legal_name}</div>
                      )}
                      {r.document && (
                        <div className="text-xs text-muted-foreground">{r.document}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.active ? "default" : "outline"}>
                        {r.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </TableCell>
                    <TableCell>{linha?.vehicles ?? "—"}</TableCell>
                    <TableCell>{linha?.chip_count ?? "—"}</TableCell>
                    <TableCell>{formatBRL(r.minimum_cents)}</TableCell>
                    <TableCell>
                      {r.last_count
                        ? `${r.last_count.vehicles} · ${r.last_count.competence}`
                        : "sem contagem"}
                    </TableCell>
                    <TableCell>
                      {linha ? formatBRL(linha.amount_cents) : "—"}
                    </TableCell>
                    <TableCell>
                      <Button size="sm" variant="outline" onClick={() => setForm(deRow(r))}>
                        Abrir
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}


    </div>
  );
}

function ResellerForm({
  form,
  onChange,
  onClose,
  onSave,
  saving,
  error,
  onChanged,
  competence,
  competenceOnChange,
}: {
  form: Form;
  onChange: (f: Form) => void;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
  error: string;
  onChanged: () => void;
  competence: string;
  competenceOnChange: (c: string) => void;
}) {
  const set = <K extends keyof Form>(k: K, v: Form[K]) => onChange({ ...form, [k]: v });
  const bandasOk = form.band_cents.length === 8;
  const podeAtivar = bandasOk || !form.active;

  return (
    <Card>
      <CardContent className="space-y-5 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {form.id
              ? `Editar ${form.trade_name || form.legal_name || "revendedor"}`
              : "Novo revendedor"}
          </h2>
          <Button size="sm" variant="ghost" onClick={onClose} disabled={saving}>
            <X className="size-4" />
          </Button>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="r-legal">Razão social</Label>
            <Input
              id="r-legal"
              value={form.legal_name}
              maxLength={150}
              placeholder="Como consta no CNPJ"
              onChange={(e) => set("legal_name", e.target.value)}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="r-trade">Nome fantasia</Label>
            <Input
              id="r-trade"
              value={form.trade_name}
              maxLength={120}
              placeholder="O nome pelo qual a equipe conhece"
              onChange={(e) => set("trade_name", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Informe a razão social, o nome fantasia, ou os dois. O nome fantasia é o que
              aparece na lista.
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-doc">CPF/CNPJ</Label>
            <Input
              id="r-doc"
              value={form.document}
              maxLength={30}
              onChange={(e) => set("document", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-contact">Contato</Label>
            <Input
              id="r-contact"
              value={form.contact_name}
              maxLength={120}
              onChange={(e) => set("contact_name", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-phone">Telefone</Label>
            <Input
              id="r-phone"
              value={form.phone}
              maxLength={30}
              onChange={(e) => set("phone", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-email">E-mail</Label>
            <Input
              id="r-email"
              type="email"
              value={form.email}
              maxLength={160}
              onChange={(e) => set("email", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-active">Situação</Label>
            <div className="flex h-10 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={form.active ? "default" : "outline"}
                onClick={() => set("active", true)}
                disabled={!podeAtivar}
                title={!bandasOk ? "Preencha as oito faixas para ativar" : undefined}
              >
                Ativo
              </Button>
              <Button
                type="button"
                size="sm"
                variant={!form.active ? "default" : "outline"}
                onClick={() => set("active", false)}
              >
                Inativo
              </Button>
            </div>
          </div>
        </div>

        <section className="space-y-3 rounded-md border p-4">
          <div>
            <h3 className="font-semibold">Faixas de preço deste revendedor</h3>
            <p className="text-sm text-muted-foreground">
              Cálculo progressivo: cada faixa cobra só os veículos que estão nela. Crescer nunca
              reduz o valor. As oito faixas são obrigatórias para ativar.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {BAND_LABELS.map((label, i) => (
              <div key={label} className="space-y-1">
                <Label htmlFor={`band-${i}`}>{label}</Label>
                <div className="flex items-center gap-1">
                  <span className="text-sm text-muted-foreground">R$</span>
                  <Input
                    id={`band-${i}`}
                    type="number"
                    min={0}
                    step="0.01"
                    value={(form.band_cents[i] ?? 0) / 100}
                    onChange={(e) => {
                      const centavos = Math.round(Number(e.target.value) * 100);
                      const copia = [...form.band_cents];
                      while (copia.length < 8) copia.push(0);
                      copia[i] = Number.isFinite(centavos) ? Math.max(0, centavos) : 0;
                      set("band_cents", copia);
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="r-min">Mensalidade mínima</Label>
              <div className="flex items-center gap-1">
                <span className="text-sm text-muted-foreground">R$</span>
                <Input
                  id="r-min"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.minimum_cents / 100}
                  onChange={(e) =>
                    set("minimum_cents", Math.max(0, Math.round(Number(e.target.value) * 100)))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="r-chip">Valor unitário do chip M2M</Label>
              <div className="flex items-center gap-1">
                <span className="text-sm text-muted-foreground">R$</span>
                <Input
                  id="r-chip"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.chip_unit_cents / 100}
                  onChange={(e) =>
                    set("chip_unit_cents", Math.max(0, Math.round(Number(e.target.value) * 100)))
                  }
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Cobrado por unidade, multiplicado pelos chips ativos vinculados a ele.
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="r-base">Veículos na base</Label>
              <Input
                id="r-base"
                type="number"
                min={0}
                value={form.base_vehicles}
                onChange={(e) =>
                  set("base_vehicles", Math.max(0, Math.trunc(Number(e.target.value))))
                }
              />
              <p className="text-xs text-muted-foreground">
                Quantidade inicial contratada. As entradas e saídas do mês somam a partir dela.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-3 rounded-md border p-4">
          <div>
            <h3 className="font-semibold">Encargos por atraso</h3>
            <p className="text-sm text-muted-foreground">
              Aplicados sobre o valor em atraso, para calcular o que o revendedor deve quando
              fica inadimplente.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="r-fine">Multa (%)</Label>
              <Input
                id="r-fine"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={form.fine_percent}
                onChange={(e) => set("fine_percent", Math.max(0, Number(e.target.value)))}
              />
              <p className="text-xs text-muted-foreground">Cobrada uma vez, no atraso.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="r-interest">Juros ao mês (%)</Label>
              <Input
                id="r-interest"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={form.interest_percent_month}
                onChange={(e) =>
                  set("interest_percent_month", Math.max(0, Number(e.target.value)))
                }
              />
              <p className="text-xs text-muted-foreground">
                Proporcionais aos dias de atraso, mês de 30 dias.
              </p>
            </div>
          </div>
        </section>

        <div className="space-y-1">
          <Label htmlFor="r-notes">Observações</Label>
          <Textarea
            id="r-notes"
            value={form.notes}
            maxLength={2000}
            onChange={(e) => set("notes", e.target.value)}
          />
        </div>

        {!bandasOk && form.active && (
          <Alert>
            <AlertDescription>
              Para ativar, preencha as oito faixas. Sem elas o sistema não calcula a mensalidade.
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={onSave} disabled={saving || !podeAtivar}>
            <Save className="mr-1 size-4" />
            {saving ? "Salvando…" : "Salvar"}
          </Button>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
        </div>

        {form.id && (
          <ResellerPanels resellerId={form.id} onChanged={onChanged} competence={competence} competenceOnChange={competenceOnChange} />
        )}
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Painéis do revendedor: indicadores, movimentação, chips e serviços  */
/* ------------------------------------------------------------------ */

function ResellerPanels({
  resellerId,
  onChanged,
  competence,
  competenceOnChange,
}: {
  resellerId: string;
  onChanged: () => void;
  competence: string;
  competenceOnChange: (c: string) => void;
}) {
  const detalhe = useServerFn(resellerDetailFn);
  const q = useQuery({
    queryKey: ["reseller-detail", resellerId, competence],
    queryFn: () => detalhe({ data: { reseller: resellerId, competence } }),
  });

  const d = q.data;

  return (
    <div className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-base font-semibold">Painel do revendedor</h3>
        <div className="space-y-1">
          <Label htmlFor="p-comp" className="text-xs">
            Competência
          </Label>
          <Input
            id="p-comp"
            type="month"
            value={competence}
            onChange={(e) => competenceOnChange(e.target.value)}
            className="h-9 w-40"
          />
        </div>
      </div>

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-1 inline size-3 animate-spin" />
          Carregando indicadores…
        </p>
      ) : q.error ? (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
        </Alert>
      ) : d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Veículos ativos" value={String(d.vehicles)} hint={`base ${d.base_vehicles}`} />
            <MiniStat
              label="Entraram no mês"
              value={`+${d.entered_month}`}
              hint="veículos"
              tone="positivo"
            />
            <MiniStat
              label="Saíram no mês"
              value={`-${d.left_month}`}
              hint="veículos"
              tone="negativo"
            />
            <MiniStat label="Total do mês" value={formatBRL(d.total_cents)} hint="a cobrar" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Chips do revendedor" value={String(d.chips.total)} hint="vinculados" />
            <MiniStat label="Chips ativos" value={String(d.chips.ativos)} hint="em operação" />
            <MiniStat label="Cancelados" value={String(d.chips.cancelados)} hint="encerrados" />
            <MiniStat label="Sem uso" value={String(d.chips.sem_uso)} hint="aguardando ou inativos" />
          </div>

          <div className="rounded-md bg-muted p-3 text-sm">
            <div className="flex justify-between">
              <span>Veículos ({d.vehicles})</span>
              <span>{formatBRL(d.vehicles_cents)}</span>
            </div>
            {d.minimum_applied && (
              <p className="text-xs text-muted-foreground">Mínimo mensal aplicado.</p>
            )}
            <div className="flex justify-between">
              <span>Serviços adicionais</span>
              <span>{formatBRL(d.services_cents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Chips M2M ({d.chips.ativos})</span>
              <span>{formatBRL(d.chips_cents)}</span>
            </div>
            <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
              <span>Total do mês</span>
              <span>{formatBRL(d.total_cents)}</span>
            </div>
          </div>

          <MovementPanel
            resellerId={resellerId}
            competence={competence}
            vehicles={d.vehicles}
            onChanged={onChanged}
          />
          <ChipsPanel resellerId={resellerId} onChanged={onChanged} />
          <ServicesPanel resellerId={resellerId} onChanged={onChanged} />
          <ResellerInvoiceHistory resellerId={resellerId} />
          <LatePanel detail={d} />
        </>
      ) : null}
    </div>
  );
}

function MiniStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "positivo" | "negativo";
}) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`text-xl font-bold ${
          tone === "positivo" ? "text-emerald-600" : tone === "negativo" ? "text-destructive" : ""
        }`}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function MovementPanel({
  resellerId,
  competence,
  vehicles,
  onChanged,
}: {
  resellerId: string;
  competence: string;
  vehicles: number;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const mover = useServerFn(addResellerMovementFn);
  const historico = useServerFn(resellerMovementsFn);
  const [kind, setKind] = useState<"entrada" | "saida">("entrada");
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState("");
  const [erro, setErro] = useState("");

  const hist = useQuery({
    queryKey: ["reseller-movements", resellerId],
    queryFn: () => historico({ data: { reseller: resellerId } }),
  });

  const m = useMutation({
    mutationFn: () =>
      mover({
        data: {
          reseller: resellerId,
          competence,
          kind,
          quantity: qty,
          reason,
          notes: "",
        },
      }),
    onSuccess: () => {
      setQty(0);
      setReason("");
      setErro("");
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      void qc.invalidateQueries({ queryKey: ["reseller-movements", resellerId] });
      onChanged();
    },
    onError: (e) => setErro(e.message),
  });

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="font-semibold">Adicionar e retirar veículos</h4>
        <p className="text-sm text-muted-foreground">
          A calculadora soma as entradas e subtrai as saídas. Hoje o revendedor tem{" "}
          <strong>{vehicles}</strong> {vehicles === 1 ? "veículo" : "veículos"}.
        </p>
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1">
          <Button
            type="button"
            size="sm"
            variant={kind === "entrada" ? "default" : "outline"}
            onClick={() => setKind("entrada")}
          >
            <ArrowUpRight className="mr-1 size-4" />
            Entrada
          </Button>
          <Button
            type="button"
            size="sm"
            variant={kind === "saida" ? "default" : "outline"}
            onClick={() => setKind("saida")}
          >
            <ArrowDownRight className="mr-1 size-4" />
            Saída
          </Button>
        </div>
        <div className="space-y-1">
          <Label htmlFor="mv-qty" className="text-xs">
            Quantidade
          </Label>
          <Input
            id="mv-qty"
            type="number"
            min={1}
            value={qty || ""}
            className="h-9 w-28"
            placeholder="ex.: 20"
            onChange={(e) => setQty(Math.max(0, Math.trunc(Number(e.target.value))))}
          />
        </div>
        <div className="min-w-40 flex-1 space-y-1">
          <Label htmlFor="mv-reason" className="text-xs">
            Motivo (opcional)
          </Label>
          <Input
            id="mv-reason"
            value={reason}
            maxLength={160}
            className="h-9"
            placeholder={kind === "entrada" ? "Novos clientes" : "Cancelamentos"}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <Button
          size="sm"
          disabled={m.isPending || qty < 1}
          onClick={() => {
            setErro("");
            m.mutate();
          }}
        >
          {m.isPending ? "Lançando…" : kind === "entrada" ? "Adicionar" : "Retirar"}
        </Button>
      </div>

      {(hist.data?.length ?? 0) > 0 && (
        <div className="max-h-48 overflow-x-auto overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Competência</TableHead>
                <TableHead>Movimento</TableHead>
                <TableHead>Motivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(hist.data ?? []).map((mv) => (
                <TableRow key={mv.id}>
                  <TableCell className="text-xs">{mv.competence}</TableCell>
                  <TableCell className="text-xs">
                    {mv.kind === "entrada" ? (
                      <span className="text-emerald-600">+{mv.quantity}</span>
                    ) : (
                      <span className="text-destructive">-{mv.quantity}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {mv.reason ?? "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

function ChipsPanel({
  resellerId,
  onChanged,
}: {
  resellerId: string;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const listar = useServerFn(availableChipsFn);
  const vincular = useServerFn(setResellerChipsFn);
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [erro, setErro] = useState("");

  const q = useQuery({ queryKey: ["chips-binding"], queryFn: () => listar() });

  const m = useMutation({
    mutationFn: (vinculo: boolean) =>
      vincular({ data: { reseller: resellerId, chips: sel, vinculo } }),
    onSuccess: () => {
      setSel([]);
      setErro("");
      void qc.invalidateQueries({ queryKey: ["chips-binding"] });
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      onChanged();
    },
    onError: (e) => setErro(e.message),
  });

  const disponiveis = (q.data?.available ?? []).filter((c) => {
    const t = busca.trim().toLowerCase();
    if (!t) return true;
    return c.iccid.toLowerCase().includes(t) || (c.msisdn ?? "").toLowerCase().includes(t);
  });

  const termo = busca.trim().toLowerCase();
  const ocupados = (q.data?.taken ?? []).filter((c) => {
    if (!termo) return false;
    return c.iccid.toLowerCase().includes(termo) || (c.msisdn ?? "").toLowerCase().includes(termo);
  });

  const alternar = (id: string) =>
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="font-semibold">Chips do revendedor</h4>
        <p className="text-sm text-muted-foreground">
          Um chip fica com uma pessoa por vez. Só aparecem para vincular os chips livres —
          um chip que já está com um cliente ou com outro revendedor precisa ser desvinculado
          antes.
        </p>
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="chip-busca" className="text-xs">
          Buscar chip livre
        </Label>
        <Input
          id="chip-busca"
          value={busca}
          maxLength={40}
          placeholder="ICCID ou linha"
          onChange={(e) => setBusca(e.target.value)}
          className="h-9"
        />
        <div className="max-h-40 overflow-y-auto rounded-md border p-2">
          {disponiveis.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum chip livre para vincular.
            </p>
          ) : (
            <ul className="space-y-1">
              {disponiveis.slice(0, 100).map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={sel.includes(c.id)}
                    onChange={() => alternar(c.id)}
                    aria-label={`Selecionar ${c.iccid}`}
                  />
                  <span className="font-mono text-xs">{c.iccid}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.msisdn ?? "sem linha"} · {c.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Ocupados que casam com a busca: aparecem, mas bloqueados e identificados. */}
        {ocupados.length > 0 && (
          <div className="rounded-md border border-dashed p-2">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Indisponíveis (já vinculados)
            </p>
            <ul className="space-y-1">
              {ocupados.slice(0, 50).map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
                >
                  <span className="font-mono text-xs line-through">{c.iccid}</span>
                  <span className="text-xs">{holderDescription(c)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Button
          size="sm"
          disabled={m.isPending || sel.length === 0}
          onClick={() => {
            setErro("");
            m.mutate(true);
          }}
        >
          {m.isPending ? "Vinculando…" : `Vincular ${sel.length || ""}`.trim()}
        </Button>
      </div>

      {sel.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          disabled={m.isPending}
          onClick={() => {
            setErro("");
            m.mutate(false);
          }}
        >
          Desvincular selecionados
        </Button>
      )}
    </section>
  );
}

function ServicesPanel({
  resellerId,
  onChanged,
}: {
  resellerId: string;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const carregar = useServerFn(resellerChargesFn);
  const salvar = useServerFn(saveResellerChargesFn);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(false);

  const q = useQuery({
    queryKey: ["reseller-charges", resellerId],
    queryFn: () => carregar({ data: { reseller: resellerId } }),
  });

  const [estado, setEstado] = useState<Record<string, { qty: number; unit: number }>>({});

  const valorDe = (key: string, padrao: number) => estado[key]?.qty ?? padrao;
  const unitDe = (key: string, padrao: number) => estado[key]?.unit ?? padrao;

  const atuais = new Map((q.data ?? []).map((c) => [c.key, c]));
  const base = (key: string, padrao: number) => {
    const atual = atuais.get(key);
    return {
      qty: estado[key]?.qty ?? (atual?.active ? atual.quantity : 0),
      unit: estado[key]?.unit ?? (atual?.unit_cents ?? padrao),
    };
  };

  const m = useMutation({
    mutationFn: () => {
      const itens = [
        ...MODULE_CATALOG.map((x) => ({ ...x, kind: "modulo" as const })),
        ...ADDITIONAL_SERVICES.map((x) => ({ ...x, kind: "servico" as const })),
      ].map((item) => {
        const b = base(item.key, item.defaultCents);
        return {
          key: item.key,
          label: item.label,
          kind: item.kind,
          quantity: b.qty,
          unit_cents: b.unit,
        };
      });
      return salvar({ data: { reseller: resellerId, items: itens } });
    },
    onSuccess: () => {
      setErro("");
      void qc.invalidateQueries({ queryKey: ["reseller-charges", resellerId] });
      void qc.invalidateQueries({ queryKey: ["reseller-detail", resellerId] });
      onChanged();
    },
    onError: (e) => setErro(e.message),
  });

  const total = [
    ...MODULE_CATALOG.map((x) => ({ ...x, kind: "modulo" as const })),
    ...ADDITIONAL_SERVICES.map((x) => ({ ...x, kind: "servico" as const })),
  ].reduce((soma, item) => {
    const b = base(item.key, item.defaultCents);
    return soma + b.qty * b.unit;
  }, 0);

  return (
    <section className="space-y-3 rounded-md border p-4">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        onClick={() => setAberto((v) => !v)}
      >
        <div>
          <h4 className="font-semibold">Módulos e serviços adicionais</h4>
          <p className="text-sm text-muted-foreground">
            Valor fixo mensal, não escala com veículos. Total: {formatBRL(total)}/mês.
          </p>
        </div>
        <Calculator className={`size-4 transition ${aberto ? "rotate-180" : ""}`} />
      </button>

      {aberto && (
        <div className="space-y-3">
          {erro && (
            <Alert variant="destructive">
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Serviço</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Qtd</TableHead>
                  <TableHead>Valor (R$)</TableHead>
                  <TableHead>Subtotal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[
                  ...MODULE_CATALOG.map((x) => ({ ...x, kind: "módulo" })),
                  ...ADDITIONAL_SERVICES.map((x) => ({ ...x, kind: "serviço" })),
                ].map((item) => {
                  const b = base(item.key, item.defaultCents);
                  return (
                    <TableRow key={item.key}>
                      <TableCell className="text-sm">{item.label}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{item.kind}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          max={999}
                          value={b.qty || ""}
                          className="h-8 w-20"
                          aria-label={`Quantidade de ${item.label}`}
                          onChange={(e) =>
                            setEstado((s) => ({
                              ...s,
                              [item.key]: {
                                qty: Math.max(0, Math.trunc(Number(e.target.value))),
                                unit: unitDe(item.key, item.defaultCents),
                              },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={b.unit / 100}
                          className="h-8 w-24"
                          aria-label={`Valor de ${item.label}`}
                          onChange={(e) =>
                            setEstado((s) => ({
                              ...s,
                              [item.key]: {
                                qty: valorDe(item.key, b.qty),
                                unit: Math.max(0, Math.round(Number(e.target.value) * 100)),
                              },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell className="text-sm">{formatBRL(b.qty * b.unit)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Button size="sm" disabled={m.isPending} onClick={() => m.mutate()}>
            <Save className="mr-1 size-4" />
            {m.isPending ? "Salvando…" : "Salvar serviços"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Quantidade zero significa que o serviço não é cobrado. Este sistema só soma — não
            emite nota fiscal nem faz gestão financeira.
          </p>
        </div>
      )}
    </section>
  );
}

function LatePanel({ detail }: { detail: ResellerDetail }) {
  const [valor, setValor] = useState(0);
  const [dias, setDias] = useState(0);

  const r = computeLateCharges(
    Math.round(valor * 100),
    dias,
    detail.fine_percent,
    detail.interest_percent_month,
  );

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div>
        <h4 className="flex items-center gap-2 font-semibold">
          <TrendingUp className="size-4" />
          Simular atraso (inadimplência)
        </h4>
        <p className="text-sm text-muted-foreground">
          Usa a multa de {detail.fine_percent}% e os juros de{" "}
          {detail.interest_percent_month}% ao mês deste revendedor.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="late-valor" className="text-xs">
            Valor em atraso (R$)
          </Label>
          <Input
            id="late-valor"
            type="number"
            min={0}
            step="0.01"
            value={valor || ""}
            onChange={(e) => setValor(Math.max(0, Number(e.target.value)))}
            className="h-9"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="late-dias" className="text-xs">
            Dias de atraso
          </Label>
          <Input
            id="late-dias"
            type="number"
            min={0}
            value={dias || ""}
            onChange={(e) => setDias(Math.max(0, Math.trunc(Number(e.target.value))))}
            className="h-9"
          />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Total com encargos</p>
          <p className="text-lg font-bold">{formatBRL(r.total_cents)}</p>
        </div>
      </div>
      {dias > 0 && (
        <div className="rounded-md bg-muted p-3 text-sm">
          <div className="flex justify-between">
            <span>Valor original</span>
            <span>{formatBRL(r.amount_cents)}</span>
          </div>
          <div className="flex justify-between">
            <span>Multa ({detail.fine_percent}%)</span>
            <span>{formatBRL(r.fine_cents)}</span>
          </div>
          <div className="flex justify-between">
            <span>Juros ({dias} dias)</span>
            <span>{formatBRL(r.interest_cents)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
            <span>Total</span>
            <span>{formatBRL(r.total_cents)}</span>
          </div>
        </div>
      )}
    </section>
  );
}
