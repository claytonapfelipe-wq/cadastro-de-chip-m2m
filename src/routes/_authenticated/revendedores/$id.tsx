import { saveFeedback } from "@/lib/save-feedback";
import { createFileRoute, Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, Loader2, Save, Trash2, X } from "lucide-react";
import { resellersFn, saveResellerFn } from "@/lib/api/resellers.functions";
import { ResellerPanels } from "@/components/app/ResellerPanels";
import { ResellerInstallmentsPanel } from "@/components/app/ResellerFinance";
import { ResellerManualCharges } from "@/components/app/ResellerManualCharges";
import { ResellerServiceOrders } from "@/components/app/ResellerServiceOrders";
import { RelatorioMensal } from "@/components/app/ResellerMonthlyReport";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { BAND_LABELS, DEFAULT_BAND_CENTS, MINIMUM_CENTS, formatBRL } from "@/lib/reseller-calculator";
import { Switch } from "@/components/ui/switch";
import { useResellerMonth } from "@/components/app/ResellerMonth";
import type { ResellerRow } from "@/lib/reseller-contracts";

export const Route = createFileRoute("/_authenticated/revendedores/$id")({
  head: () => ({
    meta: [
      { title: "Revendedor | CarBlock Chips M2M" },
      { name: "description", content: "Cadastro, contagem e cobrança de um revendedor." },
    ],
  }),
  remountDeps: ({ params }) => params.id,
  component: RevendedorPage,
});

type Form = {
  id: string;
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
  pricing_mode: "faixas" | "unitario";
  vehicle_unit_cents: number;
  minimum_cents: number;
  chip_unit_cents: number;
  base_vehicles: number;
  fine_percent: number;
  interest_percent_month: number;
};


const vazio: Form = {
  id: "",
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
  pricing_mode: "faixas",
  vehicle_unit_cents: 0,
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
    band_cents: r.band_cents.length === 8 ? r.band_cents : [...DEFAULT_BAND_CENTS],
    pricing_mode: r.pricing_mode,
    vehicle_unit_cents: r.vehicle_unit_cents,
    minimum_cents: r.minimum_cents,
    chip_unit_cents: r.chip_unit_cents,
    base_vehicles: r.base_vehicles,
    fine_percent: r.fine_percent,
    interest_percent_month: r.interest_percent_month,
  };
}

/**
 * Cadastro de UM revendedor, em página própria.
 *
 * Antes, abrir um revendedor empilhava o cadastro dele embaixo da lista de
 * todos os outros e mais os painéis de faturamento — não dava para saber o que
 * era de quem. Aqui só existe este revendedor na tela.
 *
 * Alteração não salva não sai: o `useBlocker` segura a navegação e um aviso
 * do próprio navegador cobre o fechar da aba.
 */
function RevendedorPage() {
  const { id } = Route.useParams();
  // "novo" cria um cadastro em branco; qualquer outro id abre o existente
  const ehNovo = id === "novo";
  const qc = useQueryClient();
  const navegar = useNavigate();
  const lista = useServerFn(resellersFn);
  const salvar = useServerFn(saveResellerFn);

  const q = useQuery({ queryKey: ["resellers"], queryFn: () => lista({}) });
  const row = (q.data?.rows ?? []).find((r) => r.id === id);

  const [form, setForm] = useState<Form | null>(null);
  const [original, setOriginal] = useState<Form | null>(null);
  const [erro, setErro] = useState("");
  const [competence,setCompetence] = useResellerMonth();
  const tabs = ["Resumo e fechamento","Veículos","Chips","Serviços","Histórico e pagamentos","Cadastro e preços"] as const;
  const [tab,setTab]=useState<typeof tabs[number]>(tabs[0]);
  const [service,setService]=useState(0);
  const cadastro=ehNovo||tab===tabs[5];

  // carrega o formulário quando a lista chega
  useEffect(() => {
    if (form) return;
    if (ehNovo) {
      const emBranco: Form = { ...vazio };
      setForm(emBranco);
      setOriginal(emBranco);
      return;
    }
    if (row) {
      const f = deRow(row);
      setForm(f);
      setOriginal(f);
    }
  }, [row, form, ehNovo]);

  const sujo = useMemo(
    () => Boolean(form && original && JSON.stringify(form) !== JSON.stringify(original)),
    [form, original],
  );

  // 1) navegação dentro do app: segura e pergunta
  const blocker = useBlocker({
    shouldBlockFn: () => sujo,
    withResolver: true,
    enableBeforeUnload: false,
  });
  // o useBlocker também cobre o "voltar" do navegador; o beforeunload cobre
  // fechar a aba, que a navegação do router não enxerga

  // 2) fechar/recarregar a aba: o navegador mostra o aviso nativo
  useEffect(() => {
    if (!sujo) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sujo]);

  const m = useMutation({
    mutationFn: (f: Form) =>
      salvar({
        data: {
          id: ehNovo ? null : f.id,
          revision: ehNovo ? 0 : f.revision,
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
            pricing_mode: f.pricing_mode,
            vehicle_unit_cents: f.vehicle_unit_cents,
            minimum_cents: f.minimum_cents,
            chip_unit_cents: f.chip_unit_cents,
            base_vehicles: f.base_vehicles,
            fine_percent: f.fine_percent,
            interest_percent_month: f.interest_percent_month,
          },
        },
      }),
    onSuccess: async () => {
      saveFeedback.success("Revendedor salvo.");
      setErro("");
      await qc.invalidateQueries({ queryKey: ["resellers"] });
      const nova = await lista({});
      if (ehNovo) {
        // o id nasce no banco: procura pelo documento/nome que acabou de gravar
        const criado = (nova.rows ?? []).find(
          (r) =>
            (r.legal_name ?? "") === form?.legal_name &&
            (r.document ?? "") === form?.document &&
            (r.trade_name ?? "") === form?.trade_name,
        );
        if (criado) {
          void navegar({ to: "/revendedores/$id", params: { id: criado.id }, replace: true });
        }
        return;
      }
      const atual = (nova.rows ?? []).find((r) => r.id === id);
      if (atual) {
        const f = deRow(atual);
        setForm(f);
        setOriginal(f);
      }
    },
    onError: (e) => {
      saveFeedback.error(e);
      setErro(e.message);
    },
  });

  const descartar = () => {
    if (original) setForm(original);
    setErro("");
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  if (q.isPending || !form) {
    return (
      <div className="space-y-6">
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-1 inline size-3 animate-spin" />
          Carregando revendedor…
        </p>
      </div>
    );
  }

  if (q.error || (!ehNovo && !row)) {
    return (
      <div className="space-y-6">
        <Alert variant="destructive">
          <AlertDescription>{q.error?.message ?? "Revendedor não encontrado."}</AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link to="/revendedores">
            <ArrowLeft className="mr-1 size-4" /> Voltar para a lista
          </Link>
        </Button>
      </div>
    );
  }

  const nome = form.trade_name || form.legal_name || (ehNovo ? "Novo revendedor" : "Revendedor");
  // o modo em uso é que precisa estar completo para ativar
  const usaFaixas = form.pricing_mode === "faixas";
  const precoOk = usaFaixas ? form.band_cents.length === 8 : form.vehicle_unit_cents > 0;
  const podeAtivar = precoOk || !form.active;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Revendedores"
        titulo={nome}
        descricao={
          ehNovo
            ? "Preencha o cadastro. Depois de salvar, a contagem e os chips aparecem aqui."
            : "Cadastro, contagem de veículos, chips e cobrança deste revendedor."
        }
        acoes={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/revendedores">
                <ArrowLeft className="mr-1 size-4" /> Voltar
              </Link>
            </Button>
            {sujo && (
              <Button variant="outline" onClick={descartar} disabled={m.isPending}>
                <Trash2 className="mr-1 size-4" /> Descartar alterações
              </Button>
            )}
            {cadastro && <Button onClick={() => form && m.mutate(form)} disabled={m.isPending || !podeAtivar}>
              <Save className="mr-1 size-4" />
              {m.isPending ? "Salvando…" : "Salvar"}
            </Button>}
          </div>
        }
      />

      {sujo && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" />
          Você tem alterações não salvas neste cadastro.
        </div>
      )}

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {!ehNovo && <nav aria-label="Seções do revendedor" className="flex flex-wrap gap-2">
        {tabs.map(t=><Button size="sm" type="button" key={t} aria-pressed={tab===t} variant={tab===t?"default":"outline"}
          disabled={sujo && t!==tabs[5]} onClick={()=>setTab(t)}>{t}</Button>)}
      </nav>}
      {cadastro && <>
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Identificação</h2>
            <Badge variant={form.active ? "default" : "outline"}>
              {form.active ? "Ativo" : "Inativo"}
            </Badge>
          </div>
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
              <Label>Situação</Label>
              <div className="flex h-10 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={form.active ? "default" : "outline"}
                  onClick={() => set("active", true)}
                  disabled={!podeAtivar}
                  title={
                    !precoOk
                      ? usaFaixas
                        ? "Preencha as oito faixas para ativar"
                        : "Informe o valor único por placa para ativar"
                      : undefined
                  }
                >
                  <Check className="mr-1 size-3" /> Ativo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={!form.active ? "default" : "outline"}
                  onClick={() => set("active", false)}
                >
                  <X className="mr-1 size-3" /> Inativo
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Preço */}
      <Card>
        <CardContent className="space-y-3 p-5">
          <div>
            <h2 className="text-base font-semibold">Preço dos veículos deste revendedor</h2>
          </div>

          {/* Chave do modo de cobrança: faixas ou valor único por placa. */}
          <div className="rounded-lg border bg-muted/40 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Label htmlFor="r-usar-faixas" className="cursor-pointer text-sm font-medium">
                  Usar as faixas de preço
                </Label>
                <p className="text-xs text-muted-foreground">
                  {usaFaixas
                    ? "Ligado: cálculo progressivo, cada faixa cobra só os veículos que estão nela. Crescer nunca reduz o valor."
                    : "Desligado: um valor único por placa multiplicado pela quantidade de veículos."}
                </p>
              </div>
              <Switch
                id="r-usar-faixas"
                checked={usaFaixas}
                onCheckedChange={(v) => set("pricing_mode", v ? "faixas" : "unitario")}
              />
            </div>
          </div>

          {!usaFaixas && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="r-unit">Valor único por placa</Label>
                <div className="flex items-center gap-1">
                  <span className="text-sm text-muted-foreground">R$</span>
                  <Input
                    id="r-unit"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.vehicle_unit_cents / 100}
                    onChange={(e) =>
                      set(
                        "vehicle_unit_cents",
                        Math.max(0, Math.round(Number(e.target.value) * 100)),
                      )
                    }
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Multiplicado pelos veículos do mês. A mensalidade mínima continua valendo como
                  piso.
                </p>
              </div>
              {form.vehicle_unit_cents > 0 && form.base_vehicles > 0 && (
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">
                    Com a base de {form.base_vehicles} veículos
                  </span>
                  <p className="text-2xl font-semibold tabular-nums">
                    {formatBRL(
                      Math.max(
                        form.base_vehicles * form.vehicle_unit_cents,
                        form.minimum_cents,
                      ),
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {form.base_vehicles} × {formatBRL(form.vehicle_unit_cents)}
                    {form.base_vehicles * form.vehicle_unit_cents < form.minimum_cents
                      ? ` — mínimo de ${formatBRL(form.minimum_cents)}`
                      : " por mês"}
                  </p>
                </div>
              )}
            </div>
          )}

          {usaFaixas && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BAND_LABELS.map((label, i) => (
              <div key={label} className="space-y-1">
                <Label htmlFor={`band-${i}`} className="text-xs">
                  {label}
                </Label>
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
          )}
          <div className="grid gap-3 sm:grid-cols-3">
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
                Multiplicado pelos chips ativos vinculados a ele.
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
        </CardContent>
      </Card>

      {/* Encargos e observações */}
      <Card>
        <CardContent className="space-y-3 p-5">
          <div>
            <h2 className="text-base font-semibold">Encargos por atraso</h2>
            <p className="text-sm text-muted-foreground">
              Aplicados sobre o valor em atraso quando o revendedor fica inadimplente.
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
                onChange={(e) => set("interest_percent_month", Math.max(0, Number(e.target.value)))}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="r-notes">Observações</Label>
            <Textarea
              id="r-notes"
              value={form.notes}
              maxLength={2000}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => form && m.mutate(form)} disabled={m.isPending || !podeAtivar}>
              <Save className="mr-1 size-4" />
              {m.isPending ? "Salvando…" : "Salvar cadastro"}
            </Button>
            {sujo && (
              <Button variant="outline" onClick={descartar} disabled={m.isPending}>
                Descartar alterações
              </Button>
            )}
          </div>
          {!precoOk && form.active && (
            <Alert>
              <AlertDescription>
                {usaFaixas
                  ? "Para ativar, preencha as oito faixas. Sem elas o sistema não calcula a mensalidade."
                  : "Para ativar, informe o valor único por placa. Sem ele o sistema não calcula a mensalidade."}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      </>}
      {!ehNovo && tab===tabs[3] && <section className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Recorrentes","Entram na fatura mensal"],
            ["Avulsos","Cobrança externa única"],
            ["Parcelamentos","Carnê com vencimentos próprios"],
            ["Ordens de serviço","Documento sem cobrança automática"],
          ].map(([title,hint],index)=><button key={title} type="button" aria-pressed={service===index}
            className={"rounded-xl border p-4 text-left "+(service===index?"border-primary bg-primary/5":"bg-card")}
            onClick={()=>setService(index)}>
            <strong className="block">{title}</strong>
            <span className="text-xs text-muted-foreground">{hint}</span>
          </button>)}
        </div>
        <p className="text-sm text-muted-foreground">Registre cada serviço em uma única modalidade. Para serviços distintos, indique a placa ou a OS na descrição.</p>
      </section>}
      {!ehNovo && !cadastro && (tab!==tabs[3]||service===0) && <ResellerPanels
        resellerId={form.id}
        section={tab}
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: ["resellers"] });
          void qc.invalidateQueries({ queryKey: ["reseller-dashboard"] });
        }}
        competence={competence}
        competenceOnChange={setCompetence}
      />}
      {!ehNovo && (tab===tabs[4] || (tab===tabs[3]&&service===1)) && <ResellerManualCharges history={tab===tabs[4]} key={form.id+competence+tab} resellerId={form.id} competence={competence} />}
      {!ehNovo && (tab===tabs[4] || (tab===tabs[3]&&service===2)) && <ResellerInstallmentsPanel history={tab===tabs[4]} key={form.id+tab} resellerId={form.id} ownerName={nome} ownerDocument={form.document} />}
      {!ehNovo && tab===tabs[3] && service===3 && <ResellerServiceOrders resellerId={form.id} company={{
        nome: form.trade_name || form.legal_name,
        razao: form.legal_name,
        documento: form.document,
        telefone: form.phone,
        email: form.email,
        contato: form.contact_name,
      }} />}
      {!ehNovo && tab===tabs[0] && <RelatorioMensal key={form.id+competence} resellerId={form.id} nome={nome} competence={competence} />}

      {sujo && (
        <p className="text-sm text-muted-foreground">
          Cadastro com alterações não salvas — o sistema vai pedir antes de sair.
        </p>
      )}

      {/* Pergunta ao sair com alteração pendente */}
      {blocker.status === "blocked" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-5 text-amber-600" />
                <h3 className="text-base font-semibold">Sair sem salvar?</h3>
              </div>
              <p className="text-sm text-muted-foreground">
                Você alterou o cadastro de <strong>{nome}</strong> e não salvou. Se sair agora, as
                alterações são perdidas.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => blocker.reset?.()}>
                  Continuar editando
                </Button>
                <Button
                  onClick={async () => {
                    if (form) {
                      try {
                        await m.mutateAsync(form);
                      } catch {
                        return; // erro já aparece na tela; não deixa sair
                      }
                    }
                    blocker.proceed?.();
                  }}
                  disabled={m.isPending}
                >
                  {m.isPending ? "Salvando…" : "Salvar e sair"}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    descartar();
                    blocker.proceed?.();
                  }}
                >
                  Sair sem salvar
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
