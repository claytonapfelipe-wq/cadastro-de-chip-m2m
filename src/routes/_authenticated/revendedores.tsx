import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check, ChevronDown, Loader2, Plus, Save } from "lucide-react";
import {
  resellersFn,
  saveResellerFn,
  saveResellerCountFn,
  previewResellerCountFn,
} from "@/lib/api/resellers.functions";
import type { ResellerRow } from "@/lib/reseller-contracts";
import { currentCompetence } from "@/lib/reseller-contracts";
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
      { name: "description", content: "Contratos e contagem mensal de revendedores." },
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
    band_cents: r.band_cents.length === 6 ? r.band_cents : [...DEFAULT_BAND_CENTS],
    minimum_cents: r.minimum_cents,
    chip_unit_cents: r.chip_unit_cents,
  };
}

function RevendedoresPage() {
  const qc = useQueryClient();
  const listar = useServerFn(resellersFn);
  const salvar = useServerFn(saveResellerFn);
  const q = useQuery({ queryKey: ["resellers"], queryFn: () => listar() });

  const [form, setForm] = useState<Form | null>(null);
  const [erro, setErro] = useState("");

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
          },
        },
      }),
    onSuccess: () => {
      setForm(null);
      setErro("");
      void qc.invalidateQueries({ queryKey: ["resellers"] });
    },
    onError: (e) => setErro(e.message),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Revendedores</h1>
          <p className="text-sm text-muted-foreground">
            Cada revendedor tem as suas próprias faixas de preço. O valor é calculado sobre a
            contagem de veículos informada no mês.
          </p>
        </div>
        <Button onClick={() => setForm({ ...vazio })}>
          <Plus className="mr-1 size-4" />
          Novo revendedor
        </Button>
      </div>

      {q.error && (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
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
                <TableHead>Mínimo</TableHead>
                <TableHead>Última contagem</TableHead>
                <TableHead>Valor apurado</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(q.data?.rows ?? []).map((r) => (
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
                  <TableCell>{formatBRL(r.minimum_cents)}</TableCell>
                  <TableCell>
                    {r.last_count
                      ? `${r.last_count.vehicles} veículos · ${r.last_count.competence}`
                      : "sem contagem"}
                  </TableCell>
                  <TableCell>
                    {r.last_count ? formatBRL(r.last_count.calculated_cents) : "—"}
                  </TableCell>
                  <TableCell>
                    <Button size="sm" variant="outline" onClick={() => setForm(deRow(r))}>
                      Abrir
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {form && (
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
        />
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
}: {
  form: Form;
  onChange: (f: Form) => void;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
  error: string;
}) {
  const set = <K extends keyof Form>(k: K, v: Form[K]) => onChange({ ...form, [k]: v });
  const bandasOk = form.band_cents.length === 6;
  const podeAtivar = bandasOk || !form.active;

  return (
    <Card>
      <CardContent className="space-y-5 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {form.id ? `Editar ${form.trade_name || form.legal_name || "revendedor"}` : "Novo revendedor"}
          </h2>
          <Button size="sm" variant="ghost" onClick={onClose} disabled={saving}>
            Fechar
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
                title={!bandasOk ? "Preencha as seis faixas para ativar" : undefined}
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
              reduz o valor. As seis faixas são obrigatórias para ativar.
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
                      while (copia.length < 6) copia.push(0);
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
                Cobrado por unidade, multiplicado pela quantidade de chips do mês.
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
              Para ativar, preencha as seis faixas. Sem elas o sistema não calcula a mensalidade.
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

        {form.id && <CountPanel resellerId={form.id} />}
      </CardContent>
    </Card>
  );
}

function CountPanel({ resellerId }: { resellerId: string }) {
  const qc = useQueryClient();
  const conferir = useServerFn(previewResellerCountFn);
  const lancar = useServerFn(saveResellerCountFn);
  const [competence, setCompetence] = useState(currentCompetence());
  const [vehicles, setVehicles] = useState(0);
  const [chips, setChips] = useState(0);
  const [notes, setNotes] = useState("");
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(false);

  const preview = useMutation({
    mutationFn: () =>
      conferir({ data: { reseller: resellerId, vehicles, chip_count: chips } }),
  });

  const gravar = useMutation({
    mutationFn: () =>
      lancar({
        data: { reseller: resellerId, competence, vehicles, chip_count: chips, notes },
      }),
    onSuccess: () => {
      setErro("");
      void qc.invalidateQueries({ queryKey: ["resellers"] });
    },
    onError: (e) => setErro(e.message),
  });

  return (
    <section className="space-y-3 rounded-md border p-4">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        onClick={() => setAberto((v) => !v)}
      >
        <div>
          <h3 className="font-semibold">Contagem do mês</h3>
          <p className="text-sm text-muted-foreground">
            Informe quantos veículos o revendedor tem neste mês. O sistema calcula o valor.
          </p>
        </div>
        <ChevronDown className={`size-4 transition ${aberto ? "rotate-180" : ""}`} />
      </button>

      {aberto && (
        <div className="space-y-3">
          {erro && (
            <Alert variant="destructive">
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="c-comp">Competência</Label>
              <Input
                id="c-comp"
                type="month"
                value={competence}
                onChange={(e) => setCompetence(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-veh">Veículos</Label>
              <Input
                id="c-veh"
                type="number"
                min={0}
                value={vehicles}
                onChange={(e) => setVehicles(Math.max(0, Math.trunc(Number(e.target.value))))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-chips">Chips cobrados</Label>
              <Input
                id="c-chips"
                type="number"
                min={0}
                value={chips}
                onChange={(e) => setChips(Math.max(0, Math.trunc(Number(e.target.value))))}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="c-notes">Observação</Label>
            <Textarea
              id="c-notes"
              value={notes}
              maxLength={2000}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => preview.mutate()}
              disabled={preview.isPending}
            >
              <Check className="mr-1 size-4" />
              Conferir valor
            </Button>
            <Button size="sm" onClick={() => gravar.mutate()} disabled={gravar.isPending}>
              {gravar.isPending ? "Lançando…" : "Lançar contagem"}
            </Button>
          </div>

          {preview.data && (
            <div className="rounded-md bg-muted p-3 text-sm" data-testid="preview-total">
              <div className="flex justify-between">
                <span>Veículos ({preview.data.vehicles})</span>
                <span>{formatBRL(preview.data.vehicles_subtotal_cents)}</span>
              </div>
              {preview.data.minimum_applied && (
                <p className="text-xs text-muted-foreground">Mínimo mensal aplicado.</p>
              )}
              {preview.data.charges_cents > 0 && (
                <div className="flex justify-between">
                  <span>Módulos e serviços</span>
                  <span>{formatBRL(preview.data.charges_cents)}</span>
                </div>
              )}
              {preview.data.chips_cents > 0 && (
                <div className="flex justify-between">
                  <span>Chips M2M</span>
                  <span>{formatBRL(preview.data.chips_cents)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
                <span>Total do mês</span>
                <span>{formatBRL(preview.data.total_cents)}</span>
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Módulos ({MODULE_CATALOG.map((m) => m.label).join(", ")}) e serviços adicionais (
            {ADDITIONAL_SERVICES.map((s) => s.label).join(", ")}) entram na cobrança pelo contrato
            do revendedor. Este sistema só soma — não emite nota nem faz gestão financeira.
          </p>
        </div>
      )}
    </section>
  );
}
