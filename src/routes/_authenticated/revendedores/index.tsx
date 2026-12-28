import { useResellerMonth, useMonthInvoices } from "@/components/app/ResellerMonth";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Cpu, Loader2, Plus, Store, Users, Wallet } from "lucide-react";
import { resellersFn } from "@/lib/api/resellers.functions";
import { InvoiceCyclePanel, InvoiceListPanel } from "@/components/app/ResellerInvoices";
import { ResellerLinesDashboard } from "@/components/app/ResellerMonthlyReport";
import { ResellerFinancialDashboard } from "@/components/app/ResellerFinance";
import { resellerDashboardFn } from "@/lib/api/reseller-operations.functions";
import { currentCompetence } from "@/lib/reseller-contracts";
import { formatBRL } from "@/lib/reseller-calculator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CabecalhoTela } from "@/components/app/CabecalhoTela";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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

function RevendedoresLista() {
  const navegar = useNavigate();
  const painel = useServerFn(resellerDashboardFn);
  const listar = useServerFn(resellersFn);

  const dash = useQuery({
    queryKey: ["reseller-dashboard"],
    queryFn: () => painel(),
    refetchInterval: 30000,
  });
  const q = useQuery({ queryKey: ["resellers"], queryFn: () => listar() });

  // quem edita é /revendedores/$id; esta tela é só o quadro geral e a lista
  const [competence, setCompetence] = useResellerMonth();
  const invoices = useMonthInvoices(competence);
  const [view, setView] = useState("Revendedores");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const invoiceById = new Map(invoices.data?.map((i) => [i.reseller_id, i]));
  const normalize = (v: string) =>
    v
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const rows = (q.data?.rows ?? []).filter((r) => {
    const invoice = invoiceById.get(r.id);
    return (
      [r.trade_name, r.legal_name, r.name, r.document].some((v) =>
        normalize(v ?? "").includes(normalize(search)),
      ) &&
      (!filter ||
        (filter === "ativos" && r.active) ||
        (filter === "inativos" && !r.active) ||
        (invoices.isSuccess &&
          (filter === "pendentes" ? r.active && !invoice : invoice?.status === filter)))
    );
  });

  const d = dash.data;

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Cadastros"
        titulo="Revendedores"
        descricao="Escolha o mês e abra um revendedor para conferir os serviços e fechar a competência."
        acoes={
          <Button asChild>
            <Link to="/revendedores/$id" params={{ id: "novo" }}>
              <Plus className="mr-1 size-4" />
              Novo revendedor
            </Link>
          </Button>
        }
      />

      {competence === currentCompetence() && view === "Revendedores" && (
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
                Previsão do mês atual
              </div>
              <p className="mt-1 text-2xl font-bold">{d ? formatBRL(d.amount_cents) : "—"}</p>
              <p className="text-xs text-muted-foreground">
                Estimativa {d?.competence ?? ""} — não é valor recebido
              </p>
            </CardContent>
          </Card>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {["Revendedores", "Linhas", "Financeiro"].map((v) => (
            <Button
              key={v}
              aria-pressed={view === v}
              variant={view === v ? "default" : "outline"}
              onClick={() => setView(v)}
            >
              {v}
            </Button>
          ))}
        </div>
        {view !== "Linhas" && (
          <Label>
            Competência{" "}
            <Input
              aria-label="Competência"
              className="w-44"
              type="month"
              value={competence}
              onChange={(e) => setCompetence(e.target.value)}
            />
          </Label>
        )}
      </div>
      {view === "Linhas" && (
        <ResellerLinesDashboard
          onPick={(rid) => void navegar({ to: "/revendedores/$id", params: { id: rid } })}
        />
      )}
      {view === "Financeiro" && (
        <div key={competence} className="space-y-5">
          <ResellerFinancialDashboard competence={competence} />
          <InvoiceCyclePanel competence={competence} />
          <InvoiceListPanel competence={competence} />
        </div>
      )}
      {view === "Revendedores" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-48 flex-1"
              aria-label="Buscar revendedor"
              placeholder="Nome, razão social ou CPF/CNPJ"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="rounded-lg border bg-background p-2 text-sm"
              aria-label="Filtrar revendedores"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">Todos</option>
              <option value="ativos">Ativos</option>
              <option value="inativos">Inativos</option>
              <option value="pendentes">Ativos sem fatura</option>
              <option value="aberta">Fatura aberta</option>
              <option value="paga">Fatura paga</option>
              <option value="cancelada">Fatura cancelada</option>
            </select>
            <span className="text-sm text-muted-foreground">
              {rows.length} de {q.data?.rows.length ?? 0}
            </span>
          </div>
          {invoices.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                Falha ao consultar faturas.{" "}
                <Button variant="outline" onClick={() => invoices.refetch()}>
                  Tentar novamente
                </Button>
              </AlertDescription>
            </Alert>
          )}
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
          ) : rows.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-sm text-muted-foreground">
                {invoices.isPending
                  ? "Carregando…"
                  : "Nenhum revendedor encontrado com estes filtros."}
              </CardContent>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Revendedor</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Fatura · {competence}</TableHead>
                    <TableHead>Valor</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const invoice = invoices.isSuccess ? invoiceById.get(r.id) : undefined;
                    const linha =
                      d?.competence === competence ? d.rows.find((x) => x.id === r.id) : undefined;
                    return (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium">
                            {r.trade_name ?? r.legal_name ?? r.name}
                          </div>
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
                          {!invoices.isSuccess
                            ? "—"
                            : invoice
                              ? invoice.status === "paga"
                                ? "Paga"
                                : invoice.status === "aberta"
                                  ? "Em aberto"
                                  : "Cancelada"
                              : "Sem fatura"}
                        </TableCell>
                        <TableCell>
                          {invoice
                            ? formatBRL(invoice.total_cents)
                            : linha && r.active && invoices.isSuccess
                              ? formatBRL(linha.amount_cents) + " (previsão)"
                              : "—"}
                        </TableCell>
                        <TableCell>
                          <Button size="sm" variant="outline" asChild>
                            <Link to="/revendedores/$id" params={{ id: r.id }}>
                              Conferir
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
        </>
      )}
    </div>
  );
}
