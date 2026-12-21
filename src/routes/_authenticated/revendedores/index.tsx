import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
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
import { InvoiceCyclePanel, InvoiceListPanel } from "@/components/app/ResellerInvoices";
import { ResellerLinesDashboard } from "@/components/app/ResellerMonthlyReport";
import { ResellerFinancialDashboard } from "@/components/app/ResellerFinance";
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

export const Route = createFileRoute("/_authenticated/revendedores/")({
  head: () => ({
    meta: [
      { title: "Revendedores | CarBlock Chips M2M" },
      { name: "description", content: "Contratos, veículos, chips e faturamento de revendedores." },
    ],
  }),
  component: RevendedoresLista,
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
  pricing_mode: "faixas" | "unitario";
  vehicle_unit_cents: number;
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
    band_cents:
      r.band_cents.length === 8 ? r.band_cents : [...DEFAULT_BAND_CENTS],
    pricing_mode: r.pricing_mode,
    vehicle_unit_cents: r.vehicle_unit_cents,
    minimum_cents: r.minimum_cents,
    chip_unit_cents: r.chip_unit_cents,
    base_vehicles: r.base_vehicles,
    fine_percent: r.fine_percent,
    interest_percent_month: r.interest_percent_month,
  };
}

function RevendedoresLista() {
  const qc = useQueryClient();
  const navegar = useNavigate();
  const painel = useServerFn(resellerDashboardFn);
  const listar = useServerFn(resellersFn);
  const salvar = useServerFn(saveResellerFn);

  const dash = useQuery({ queryKey: ["reseller-dashboard"], queryFn: () => painel(), refetchInterval: 30000 });
  const q = useQuery({ queryKey: ["resellers"], queryFn: () => listar() });

  // quem edita é /revendedores/$id; esta tela é só o quadro geral e a lista
  const [competence, setCompetence] = useState(currentCompetence());

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["resellers"] });
    void qc.invalidateQueries({ queryKey: ["reseller-dashboard"] });
  };

  const d = dash.data;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Cadastros"
        titulo="Revendedores"
        descricao="Cada revendedor tem as suas faixas de preço. A cobrança acompanha a contagem de veículos do mês, feita entre o dia 8 e o 15."
        acoes={
          <Button asChild>
            <Link to="/revendedores/$id" params={{ id: "novo" }}>
              <Plus className="mr-1 size-4" />
              Novo revendedor
            </Link>
          </Button>
        }
      />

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
              Previsto no mês
            </div>
            <p className="mt-1 text-2xl font-bold">
              {d ? formatBRL(d.amount_cents) : "—"}
            </p>
            <p className="text-xs text-muted-foreground">Estimativa {d?.competence ?? ""} — não é valor recebido</p>
          </CardContent>
        </Card>
      </div>

      <ResellerLinesDashboard onPick={(rid) => void navegar({ to: "/revendedores/$id", params: { id: rid } })} />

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

      <ResellerFinancialDashboard competence={competence} />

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
                <TableHead>Serviços</TableHead>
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
                    <TableCell>
                      <div>{linha?.vehicles ?? "—"}</div>
                      {r.last_count && (
                        <div className="text-xs text-muted-foreground">
                          última contagem {r.last_count.vehicles} · {r.last_count.competence}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>{linha?.chip_count ?? "—"}</TableCell>
                    <TableCell>
                      {linha ? formatBRL(linha.services_cents ?? 0) : "—"}
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold">
                        {linha ? formatBRL(linha.amount_cents) : "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        veículos + chips + serviços
                      </div>
                    </TableCell>
                    <TableCell>
                      <Button size="sm" variant="outline" asChild>
                        <Link to="/revendedores/$id" params={{ id: r.id }}>
                          Abrir
                        </Link>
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
