import { summary as tagSummary } from "@/lib/airtags";
import { TagDashboard, useTags } from "@/components/app/AirTags";
import { Produtividade } from "@/components/app/Produtividade";
import { Disputes } from "@/components/app/Disputes";
import { InvoiceReview } from "@/components/app/InvoiceReview";
import { chipOptionsFn } from "@/lib/api/chips.functions";
import { ChipFormDialog } from "@/components/app/ChipDialogs";
import { ManagementReports } from "@/components/app/ManagementReports";
import { QualityReview } from "@/components/app/QualityReview";
import { Margins } from "@/components/app/Margins";
import { CentralPendencias } from "@/components/app/CentralPendencias";
import { FinancialLines } from "@/components/app/FinancialLines";
import type { FinancialFilter } from "@/lib/financial-lines";
import { plural } from "@/lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ChipCustomerDetails, CustomerForm } from "@/components/app/CustomerDialogs";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { can } from "@/lib/user-rules";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cpu,
  FileSpreadsheet,
  PackageCheck,
  PackageX,
  Plus,
  Upload,
  RotateCcw,
  Send,
  ShieldOff,
  Store,
  Truck,
  Undo2,
  Wallet,
} from "lucide-react";
import { dashboardGeralFn } from "@/lib/api/suppliers.functions";
import { dashboardIndicadoresFn } from "@/lib/api/dashboard-indicadores.functions";
import { conferencesFn } from "@/lib/api/conferences.functions";
import { chipFilterSchema } from "@/lib/chip-rules";
import { conferenceFilter } from "@/lib/conference-rules";
import { reais, estoquePorFornecedor } from "@/lib/dashboard-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const Route = createFileRoute("/_authenticated/painel")({
  component: Painel,
  head: () => ({ meta: [{ title: "Dashboard | Carblock Rastreadores" }] }),
});

/* ---------------------------------------------------------------------- */
/* Acesso rápido — primeiro na tela, como pediu                           */
/* ---------------------------------------------------------------------- */

const ATALHOS = [
  { to: "/chips", label: "Chips M2M", Icone: Cpu, filtro: chipFilterSchema.parse({}) },
  { to: "/estoque", label: "Estoque", Icone: PackageCheck, filtro: {} },
  { to: "/clientes", label: "Clientes", Icone: Building2, filtro: {} },
  { to: "/fornecedores", label: "Fornecedores", Icone: Truck, filtro: {} },
  { to: "/conferencias", label: "Conferências", Icone: ClipboardCheck, filtro: {} },
  { to: "/cancelamentos", label: "Cancelamentos", Icone: Send, filtro: {} },
  { to: "/tarefas", label: "Tarefas do dia", Icone: ClipboardList, filtro: {} },
  { to: "/importacao", label: "Importar / Exportar", Icone: FileSpreadsheet, filtro: {} },
] as const;

function Atalhos() {
  return (
    <section>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {ATALHOS.map(({ to, label, Icone, filtro }) => (
          <Link key={to} to={to} search={filtro as never}>
            <Card className="h-full transition hover:border-primary/40 hover:shadow-sm">
              <CardContent className="flex flex-col items-center gap-1.5 p-3 text-center">
                <Icone className="h-5 w-5 text-[#7070FF]" />
                <span className="text-[11px] font-semibold leading-tight">{label}</span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------- */
/* Cartões de número                                                      */
/* ---------------------------------------------------------------------- */

type Cartao = {
  titulo: string;
  ajuda: string;
  valor: number;
  Icone: typeof Activity;
  cor: string;
  fundo: string;
  borda: string;
  to?: string;
  busca?: unknown;
};

function Grade({ cartoes, colunas = 4 }: { cartoes: Cartao[]; colunas?: number }) {
  return (
    <div
      className={
        colunas === 4
          ? "grid grid-cols-2 gap-3 lg:grid-cols-4"
          : "grid grid-cols-1 gap-3 sm:grid-cols-3"
      }
    >
      {cartoes.map(({ titulo, ajuda, valor, Icone, cor, to, busca }) => {
        const zero = valor === 0;
        const corpo = (
          <div className="cartao-numero h-full p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {titulo}
              </p>
              <span className="icone-cartao flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                <Icone className={`h-4 w-4 ${zero ? "opacity-50" : ""}`} />
              </span>
            </div>
            <p
              className={`num-cartao mt-2 text-[30px] font-bold leading-none tabular-nums ${
                zero ? "opacity-45" : ""
              }`}
            >
              {valor.toLocaleString("pt-BR")}
            </p>
            <p className="mt-2 text-[11px] leading-tight text-muted-foreground">{ajuda}</p>
          </div>
        );
        return to ? (
          <Link key={titulo} to={to as never} search={(busca ?? {}) as never}>
            {corpo}
          </Link>
        ) : (
          <div key={titulo}>{corpo}</div>
        );
      })}
    </div>
  );
}


/* ---------------------------------------------------------------------- */
/* Gráficos do painel: barras e rosca, com os números que já temos         */
/* ---------------------------------------------------------------------- */

const CORES_ROSCA = ["#2F49E0", "#4E7BFF", "#F5A524", "#E6004C", "#8B93AE", "#22C55E"];

function GraficoRosca({ partes }: { partes: { rotulo: string; valor: number }[] }) {
  const total = partes.reduce((a, b) => a + b.valor, 0);
  const raio = 54;
  const volta = 2 * Math.PI * raio;
  let corrido = 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative h-[140px] w-[140px] shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle cx="70" cy="70" r={raio} fill="none" stroke="#EDF0F7" strokeWidth="18" />
          {total > 0 &&
            partes.map((p, i) => {
              const fracao = p.valor / total;
              const dash = fracao * volta;
              const el = (
                <circle
                  key={p.rotulo}
                  cx="70"
                  cy="70"
                  r={raio}
                  fill="none"
                  stroke={CORES_ROSCA[i % CORES_ROSCA.length]}
                  strokeWidth="18"
                  strokeDasharray={`${dash} ${volta - dash}`}
                  strokeDashoffset={-corrido}
                  strokeLinecap="butt"
                />
              );
              corrido += dash;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[22px] font-bold leading-none tabular-nums">
            {total.toLocaleString("pt-BR")}
          </span>
          <span className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            chips
          </span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5">
        {partes.map((p, i) => (
          <li key={p.rotulo} className="flex items-center gap-2 text-xs">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ background: CORES_ROSCA[i % CORES_ROSCA.length] }}
            />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{p.rotulo}</span>
            <span className="shrink-0 font-semibold tabular-nums">{p.valor.toLocaleString("pt-BR")}</span>
            <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
              {total > 0 ? Math.round((p.valor / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GraficoBarras({ barras }: { barras: { rotulo: string; valor: number }[] }) {
  const maior = Math.max(1, ...barras.map((b) => b.valor));
  return (
    <div>
      <div className="flex h-[140px] items-end gap-2">
        {barras.map((b) => (
          <div key={b.rotulo} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">
              {b.valor > 0 ? b.valor.toLocaleString("pt-BR") : ""}
            </span>
            <div
              className="w-full rounded-t-[4px] bg-[#2F49E0]/85 transition-all hover:bg-[#2F49E0]"
              style={{ height: `${Math.max(3, (b.valor / maior) * 100)}%` }}
              title={`${b.rotulo}: ${b.valor}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        {barras.map((b) => (
          <span
            key={b.rotulo}
            className="min-w-0 flex-1 truncate text-center text-[10px] text-muted-foreground"
          >
            {b.rotulo}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Página                                                                 */
/* ---------------------------------------------------------------------- */

function Painel() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState<"chip" | "customer" | null>(null);
  const optionsFn = useServerFn(chipOptionsFn);
  const options = useQuery({
    queryKey: ["chip-options"], queryFn: () => optionsFn(), enabled: creating === "chip",
  });
  const refresh = () => atualizarIndicadoresDeChips(qc);
  const [group, setGroup] = useState<FinancialFilter["group"] | null>(null);
  const details = (key: FinancialFilter["group"], label = "Ver linhas") => (
    <Button variant="link" size="sm" className="h-auto px-0 pt-2" onClick={() => setGroup(key)}>
      {label} <ArrowRight className="ml-1 h-3.5 w-3.5" />
    </Button>
  );
  const [clienteId, setClienteId] = useState<string | null>(null);
  const { me } = Route.useRouteContext();
  const getDash = useServerFn(dashboardGeralFn);
  const getIndicadores = useServerFn(dashboardIndicadoresFn);
  const getConf = useServerFn(conferencesFn);

  const dash = useQuery({
    queryKey: ["dashboard-geral"],
    queryFn: () => getDash(),
    refetchInterval: 60000,
  });
  const indicadores = useQuery({
    queryKey: ["dashboard-indicadores"],
    queryFn: () => getIndicadores(),
    refetchInterval: 60000,
  });
  const pendentes = useQuery({
    queryKey: ["conferences", conferenceFilter.parse({})],
    queryFn: () => getConf({ data: conferenceFilter.parse({}) }),
    refetchInterval: 60000,
  });

  const d = dash.data;
  const fornecedores = d ? estoquePorFornecedor(d.estoque) : [];
  const f = d?.financeiro;
  const extra = indicadores.data;
  const previsao = extra?.financeiro;
  const tags = useTags();
  const tagAmount = (month: string) => tagSummary(tags.data ?? [], month).forecast;
  const tagNote = tags.data ? "Chips + AirTags + revendedores" : "Parcial · sem dados de AirTags";

  if (dash.isPending && !d) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Consultando os indicadores reais do sistema…</p>
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  // Uma falha de leitura nunca deve parecer um banco de dados vazio.
  if (dash.isError && !d) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-bold">Dashboard temporariamente indisponível</h1>
        <Alert variant="destructive"><AlertDescription>
          A consulta aos indicadores falhou. Os números não foram substituídos por zeros.
          Verifique a conexão ou tente novamente.
        </AlertDescription></Alert>
        <Button onClick={() => dash.refetch()}>Tentar novamente</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Saudação e linha de ações, como no modelo */}
      <div className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Cadastro de chips M2M
          </p>
          <h1 className="mt-1.5 text-[28px] font-bold tracking-tight">
            Bem-vindo de volta, {me.full_name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {d?.is_admin
              ? "Visão completa da operação, com os valores."
              : "Acompanhe o estoque, as tarefas e os cancelamentos da equipe."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d?.is_admin && <ManagementReports />}
          {d?.is_admin && <InvoiceReview />}
          {d?.is_admin && <Disputes />}
          {d?.is_admin && <QualityReview />}
          <Button size="sm" className="h-9 rounded-lg px-3.5" onClick={() => setCreating("chip")}
            disabled={creating === "chip" && options.isPending}>
            <Plus className="mr-1.5 h-4 w-4" />
            {creating === "chip" && options.isPending ? "Carregando…" : "Novo chip"}
          </Button>
          <Button asChild size="sm" variant="outline" className="h-9 rounded-lg px-3.5">
            <Link to="/importacao">
              <Upload className="mr-1.5 h-4 w-4" /> Importar planilha
            </Link>
          </Button>
          <Button size="sm" variant="outline" className="h-9 rounded-lg px-3.5" onClick={() => setCreating("customer")}>
            <Building2 className="mr-1.5 h-4 w-4" /> Novo cliente
          </Button>
          <Button asChild size="sm" variant="outline" className="h-9 rounded-lg px-3.5">
            <Link to="/revendedores">
              <Store className="mr-1.5 h-4 w-4" /> Revendedores
            </Link>
          </Button>
        </div>
      </div>


      <TagDashboard q={tags} />
      {creating === "customer" && <CustomerForm initial={null} onClose={() => setCreating(null)} onSaved={refresh} />}
      {creating === "chip" && options.data && (
        <ChipFormDialog initial={null} options={options.data} onClose={() => setCreating(null)} onSaved={refresh} />
      )}
      {creating === "chip" && !options.data && options.error && (
        <Alert variant="destructive"><AlertDescription>
          Não foi possível carregar fornecedores e operadoras.
          <Button variant="outline" size="sm" onClick={() => options.refetch()}>Tentar novamente</Button>
          <Button variant="ghost" size="sm" onClick={() => setCreating(null)}>Cancelar</Button>
        </AlertDescription></Alert>
      )}
      {dash.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Não foi possível carregar o painel.
            <Button size="sm" variant="outline" className="ml-3" onClick={() => dash.refetch()}>
              Tentar de novo
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {d && (
        <CentralPendencias
          counts={indicadores.isError ? undefined : extra?.pendencias}
          conferences={pendentes.isError ? undefined : pendentes.data}
          finance={d.is_admin ? f : undefined}
          onFinance={setGroup}
        />
      )}

      {d?.is_admin && <Produtividade />}

      {/* 3. dois cartões como no modelo: situação dos chips e valores do mês */}
      {d && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="cartao-numero p-4 sm:p-5">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Situação dos chips</h2>
              <span className="text-[11px] text-muted-foreground">agora</span>
            </div>
            <GraficoRosca
              partes={[
                { rotulo: "Ativos", valor: d.linhas.ativos },
                { rotulo: "Aguardando ativação", valor: d.linhas.aguardando + d.linhas.reservadas },
                { rotulo: "Reativação solicitada", valor: d.linhas.reativacao },
                { rotulo: "Inativos", valor: d.linhas.inativos },
                { rotulo: "Cancelados", valor: d.linhas.cancelados },
                { rotulo: "Em cancelamento", valor: d.linhas.em_cancelamento },
                { rotulo: "Descartados", valor: d.linhas.descartados },
              ].filter((x) => x.valor > 0)}
            />
          </div>

          <div className="cartao-numero p-4 sm:p-5">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Estoque por fornecedor</h2>
              <Link to="/estoque" className="text-[11px] font-medium text-primary hover:underline">
                Ver estoque
              </Link>
            </div>
            <GraficoBarras
              barras={fornecedores
                .slice()
                .sort((a, b) => b.estoque - a.estoque)
                .slice(0, 7)
                .map((g) => ({
                  rotulo: g.nome.split(" ")[0] ?? g.nome,
                  valor: g.estoque,
                }))}
            />
          </div>
        </div>
      )}

      {/* Indicadores operacionais completos: cada situação com definição explícita. */}
      {d && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Chips M2M — situação geral</h2>
            <p className="text-xs text-muted-foreground">
              {d.linhas.total.toLocaleString("pt-BR")} chips cadastrados · contagens por situação, incluindo os vinculados.
            </p>
          </div>
          <Grade cartoes={[
            { titulo: "Ativos", ajuda: "Todas as linhas com situação ativo", valor: d.linhas.ativos, Icone: Activity, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "ativo" }) },
            { titulo: "Vinculados ativos", ajuda: "Com cliente ou revendedor", valor: d.linhas.em_uso, Icone: Store, cor: "", fundo: "", borda: "" },
            { titulo: "Aguardando ativação", ajuda: "Livres + reservadas, sem excluir vínculos", valor: d.linhas.aguardando + d.linhas.reservadas, Icone: Clock, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "aguardando_ativacao" }) },
            { titulo: "Em cancelamento", ajuda: "Solicitações ainda em andamento", valor: d.linhas.em_cancelamento, Icone: Send, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "em_cancelamento" }) },
            { titulo: "Cancelados", ajuda: "Cancelamento confirmado", valor: d.linhas.cancelados, Icone: Ban, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "cancelado" }) },
            { titulo: "Inativos", ajuda: "Linhas sem atividade", valor: d.linhas.inativos, Icone: ShieldOff, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "inativo" }) },
            { titulo: "Descartados", ajuda: "Retirados definitivamente de circulação", valor: d.linhas.descartados, Icone: PackageX, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "descartado" }) },
            { titulo: "Reativação solicitada", ajuda: "Aguardando retorno da operadora", valor: d.linhas.reativacao, Icone: RotateCcw, cor: "", fundo: "", borda: "", to: "/chips", busca: chipFilterSchema.parse({ status: "reativacao_solicitada" }) },
          ]} />
        </section>
      )}

      {indicadores.isError && (
        <Alert variant="destructive"><AlertDescription>
          Não foi possível consultar os cadastros e a previsão financeira. Os valores não foram substituídos por zero.
          <Button size="sm" variant="outline" className="ml-3" onClick={() => indicadores.refetch()}>Tentar novamente</Button>
        </AlertDescription></Alert>
      )}
      {indicadores.isPending && <Skeleton className="h-32 w-full rounded-xl" />}

      {extra && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Cadastros — clientes, fornecedores e revendedores</h2>
            <p className="text-xs text-muted-foreground">Total de registros, situação ativa e novos clientes por período.</p>
          </div>
          <Grade cartoes={[
            { titulo: "Clientes cadastrados", ajuda: "Todos os clientes", valor: extra.clientes.total, Icone: Building2, cor: "", fundo: "", borda: "", to: "/clientes" },
            { titulo: "Clientes ativos", ajuda: "Cadastro ativo", valor: extra.clientes.ativos, Icone: CheckCircle2, cor: "", fundo: "", borda: "", to: "/clientes" },
            { titulo: "Clientes inativos", ajuda: "Cadastro inativo", valor: extra.clientes.inativos, Icone: ShieldOff, cor: "", fundo: "", borda: "" },
            { titulo: "Novos clientes — 7 dias", ajuda: "Últimos sete dias corridos", valor: extra.clientes.ultimos7, Icone: Plus, cor: "", fundo: "", borda: "" },
            { titulo: "Novos clientes — 30 dias", ajuda: "Últimos trinta dias corridos", valor: extra.clientes.ultimos30, Icone: Plus, cor: "", fundo: "", borda: "" },
            { titulo: "Fornecedores ativos", ajuda: `${extra.fornecedores.total} cadastrados · ${extra.fornecedores.inativos} inativos`, valor: extra.fornecedores.ativos, Icone: Truck, cor: "", fundo: "", borda: "", to: "/fornecedores" },
            { titulo: "Revendedores ativos", ajuda: `${extra.revendedores.total} cadastrados · ${extra.revendedores.inativos} inativos`, valor: extra.revendedores.ativos, Icone: Store, cor: "", fundo: "", borda: "", to: "/revendedores" },
          ]} />
        </section>
      )}

      {d?.is_admin && group && <FinancialLines group={group} onClose={() => setGroup(null)} />}
      {d?.is_admin && previsao && (
        <Margins summary={previsao.margins} customers={previsao.clientes} openCustomer={setClienteId} openGroup={setGroup} />
      )}
      {d?.is_admin && previsao && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Previsão financeira — clientes e revendedores</h2>
            <p className="text-xs text-muted-foreground">
              Estimativas baseadas nos valores e regras de cobrança cadastrados. Não representam faturas pagas nem valores recebidos.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { grupo: "clientes" as const, titulo: "Previsto de clientes · chips", valor: previsao.clientes_cents, detalhe: `${previsao.clientes_com_linhas} clientes com chips ativos vinculados` },
              { titulo: "Previsto de revendedores", valor: previsao.revendedores_cents, detalhe: `Competência ${previsao.competencia} · revendedores ativos` },
              { titulo: "Total projetado", valor: previsao.clientes_cents + previsao.revendedores_cents + tagAmount(previsao.meses?.[0]?.month ?? previsao.competencia), detalhe: tagNote },
              { grupo: "cancelamento" as const, titulo: "Gastos com cancelamentos", valor: f?.taxa_cancelamento_cents ?? 0, detalhe: "Taxas registradas nas linhas · acumulado, não mensal" },
            ].map((item) => (
              <div key={item.titulo} className="cartao-numero p-4">
                <p className="text-xs font-semibold">{item.titulo}</p>
                <p className="mt-2 text-xl font-bold tabular-nums">{reais(item.valor)}</p>
                <p className="mt-2 text-xs text-muted-foreground">{item.detalhe}</p>
                {item.grupo && details(item.grupo)}
              </div>
            ))}
          </div>
          {clienteId && (
            <ChipCustomerDetails id={clienteId} onClose={() => setClienteId(null)}
              onSaved={() => atualizarIndicadoresDeChips(qc)} />
          )}
          {previsao.meses && <details className="rounded-xl border bg-card p-4">
            <summary className="cursor-pointer font-semibold">Planos de clientes · previsão para 12 meses</summary>
            <p className="my-2 text-sm">{tags.data ? "Projeção com chips e AirTags ativos." : "Projeção parcial sem AirTags."} {previsao.semPlano} linha(s) sem plano confirmado usam o valor mensal anterior.</p>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{previsao.meses.map(m=><div key={m.month} className="rounded-lg bg-muted p-2 text-sm">{m.month.split("-").reverse().join("/")} · <strong>{reais(m.amount + tagAmount(m.month))}</strong></div>)}</div>
          </details>}
          {previsao.inativosComLinha>0 && <Alert><AlertDescription>{previsao.inativosComLinha} linha(s) ativa(s) de clientes inativos · custo mensal conhecido {reais(previsao.custoInativos)}. Confira o destino das linhas.</AlertDescription></Alert>}
          {previsao.clientes_sem_preco > 0 && (
            <Alert><AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                {previsao.clientes_sem_preco} linha(s) ativa(s) de clientes sem valor de venda positivo:
                a previsão de clientes está incompleta.
                <div>{details("mensalidades", "Revisar mensalidades")}</div>
              </AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardContent className="space-y-3 p-4">
              <h3 className="font-semibold">Equivalente mensal por cliente · chips</h3>
              {previsao.clientes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum cliente com chips ativos vinculados.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {previsao.clientes.map((c) => (
                    <div key={c.id} className="flex items-start justify-between gap-3 border-b pb-2 text-sm">
                      <div className="min-w-0">
                        {can(me.role, "clientes.editar") ? (
                          <button type="button" title="Abrir ficha e editar mensalidades"
                            className="block max-w-full truncate font-medium text-primary underline underline-offset-2"
                            onClick={() => setClienteId(c.id)}>{c.nome}</button>
                        ) : <p className="truncate font-medium">{c.nome}</p>}
                        <p className="text-xs text-muted-foreground">{c.linhas} linha(s) ativa(s){c.sem_preco ? ` · ${c.sem_preco} sem valor` : ""}</p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{reais(c.previsto_cents)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent></Card>
            <Card><CardContent className="space-y-3 p-4">
              <h3 className="font-semibold">Previsão por revendedor</h3>
              {previsao.revendedores.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum revendedor ativo.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {previsao.revendedores.map((r) => (
                    <div key={r.id} className="flex items-start justify-between gap-3 border-b pb-2 text-sm">
                      <div className="min-w-0"><Link className="block truncate font-medium text-primary underline underline-offset-2" to="/revendedores/$id" params={{ id: r.id }}>{r.nome}</Link>
                        <p className="text-xs text-muted-foreground">{r.veiculos} veículos · {r.chips} chips faturáveis</p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{reais(r.previsto_cents)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent></Card>
          </div>
        </section>
      )}

      {/* 5. o que realmente temos: estoque aberto por fornecedor */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">O que temos de estoque</h2>
          <Button asChild size="sm" variant="ghost">
            <Link to="/estoque">
              Ver o estoque completo <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        {dash.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-xl" />
            ))}
          </div>
        ) : (
          <>
            <Grade
              cartoes={[
                {
                  titulo: "Prontas para vender",
                  ajuda: "Ativas, sem cliente e sem revendedor",
                  valor: d?.linhas.livres ?? 0,
                  Icone: PackageCheck,
                  cor: "text-emerald-700 dark:text-emerald-400",
                  fundo: "bg-emerald-50 dark:bg-emerald-950/30",
                  borda: "border-emerald-200 dark:border-emerald-900",
                  to: "/chips",
                  busca: chipFilterSchema.parse({ status: "ativo" }),
                },
                {
                  titulo: "Aguardando ativação",
                  ajuda: "Chegaram e ainda não foram ativadas",
                  valor: d?.linhas.aguardando ?? 0,
                  Icone: Clock,
                  cor: "text-blue-700 dark:text-blue-400",
                  fundo: "bg-blue-50 dark:bg-blue-950/30",
                  borda: "border-blue-200 dark:border-blue-900",
                  to: "/chips",
                  busca: chipFilterSchema.parse({ status: "aguardando_ativacao" }),
                },
                {
                  titulo: "Em uso (com titular)",
                  ajuda: "Vinculadas a cliente ou revendedor",
                  valor: d?.linhas.em_uso ?? 0,
                  Icone: Activity,
                  cor: "text-violet-700 dark:text-violet-400",
                  fundo: "bg-violet-50 dark:bg-violet-950/30",
                  borda: "border-violet-200 dark:border-violet-900",
                  to: "/chips",
                  busca: chipFilterSchema.parse({ status: "ativo" }),
                },
                {
                  titulo: "Inativas (não servem)",
                  ajuda: "Canceladas pela operadora — não voltam",
                  valor: d?.linhas.inativos ?? 0,
                  Icone: ShieldOff,
                  cor: "text-slate-700 dark:text-slate-300",
                  fundo: "bg-slate-100 dark:bg-slate-900/50",
                  borda: "border-slate-300 dark:border-slate-800",
                  to: "/chips",
                  busca: chipFilterSchema.parse({ status: "inativo" }),
                },
              ]}
            />

            {/* Quebra por fornecedor: a resposta ao "de qual fornecedor?" */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {fornecedores.map((g) => (
                <Card key={g.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{g.nome}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {plural(g.operadoras.length, "operadora")}
                        </p>
                      </div>
                      <Badge variant="secondary" className="shrink-0 tabular-nums">
                        {g.estoque.toLocaleString("pt-BR")}
                      </Badge>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {g.disponiveis} prontas
                      </span>
                      {g.aguardando > 0 && (
                        <span className="text-blue-700 dark:text-blue-400">
                          {g.aguardando} aguardando
                        </span>
                      )}
                      {g.inativas > 0 && (
                        <span className="text-muted-foreground">{g.inativas} inativas</span>
                      )}
                    </div>

                    <div className="mt-3 space-y-1">
                      {g.operadoras
                        .filter((o) => o.estoque > 0 || o.inativas > 0)
                        .map((o) => (
                          <div
                            key={o.carrier_name}
                            className="flex items-baseline justify-between gap-2 text-xs"
                          >
                            <span className="truncate text-muted-foreground">{o.carrier_name}</span>
                            <span
                              className={`shrink-0 font-semibold tabular-nums ${
                                o.situacao === "zerado"
                                  ? "text-red-600 dark:text-red-400"
                                  : o.situacao === "abaixo"
                                    ? "text-amber-600 dark:text-amber-400"
                                    : ""
                              }`}
                            >
                              {o.estoque}
                              {o.aguardando > 0 && (
                                <span className="ml-1 font-normal text-blue-600 dark:text-blue-400">
                                  +{o.aguardando}
                                </span>
                              )}
                            </span>
                          </div>
                        ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </section>

      {/* 6. tarefas e cancelamentos */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <ClipboardList className="h-4 w-4 text-muted-foreground" />
                Tarefas da equipe
              </h2>
              <Button asChild size="sm" variant="ghost">
                <Link to="/tarefas">Abrir</Link>
              </Button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { r: "Em aberto", v: d?.tarefas.pendentes ?? 0, c: "" },
                { r: "Atrasadas", v: d?.tarefas.atrasadas ?? 0, c: "text-red-600 dark:text-red-400" },
                { r: "Sem dono", v: d?.tarefas.sem_dono ?? 0, c: "text-amber-600 dark:text-amber-400" },
                {
                  r: "Concluídas hoje",
                  v: d?.tarefas.concluidas_hoje ?? 0,
                  c: "text-emerald-600 dark:text-emerald-400",
                },
              ].map(({ r, v, c }) => (
                <div key={r}>
                  <p className="text-[11px] leading-tight text-muted-foreground">{r}</p>
                  <p className={`text-xl font-bold tabular-nums ${c}`}>{v}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {plural(d?.tarefas.concluidas_semana ?? 0, "concluída", "concluídas")} nos
              últimos 7 dias.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <Send className="h-4 w-4 text-muted-foreground" />
                Cancelamentos
              </h2>
              <Button asChild size="sm" variant="ghost">
                <Link to="/cancelamentos">Abrir</Link>
              </Button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { r: "Em andamento", v: d?.cancelamento.pedidos_abertos ?? 0, c: "text-amber-600 dark:text-amber-400" },
                { r: "Fora do prazo", v: d?.cancelamento.atrasados ?? 0, c: "text-red-600 dark:text-red-400" },
                { r: "Reativações", v: d?.cancelamento.reativacoes_pedidas ?? 0, c: "text-indigo-600 dark:text-indigo-400" },
                {
                  r: "Linhas (30 dias)",
                  v: d?.cancelamento.linhas_30d ?? 0,
                  c: "",
                },
              ].map(({ r, v, c }) => (
                <div key={r}>
                  <p className="text-[11px] leading-tight text-muted-foreground">{r}</p>
                  <p className={`text-xl font-bold tabular-nums ${c}`}>{v}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {plural(d?.cancelamento.processos ?? 0, "processo")} aguardando
              conferência de 72h.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 6. Conferências pendentes */}
      <Card>
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Conferências pendentes</h2>
              <p className="text-sm text-muted-foreground">
                {pendentes.data
                  ? `${plural(pendentes.data.pending, "pendente")} · ${plural(pendentes.data.overdue, "atrasada")}`
                  : "Acompanhamento de cancelamentos"}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/conferencias" search={conferenceFilter.parse({})}>
                Ver conferências
              </Link>
            </Button>
          </div>
          {pendentes.isPending ? (
            <Skeleton className="mt-5 h-24 w-full" />
          ) : !pendentes.data?.rows.length ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-emerald-500" />
              Nenhuma conferência pendente.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-3">Linha / ICCID</th>
                    <th className="p-3">Operadora</th>
                    <th className="p-3">Prazo</th>
                    <th className="p-3">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {pendentes.data.rows.slice(0, 8).map((c) => (
                    <tr key={c.id} className="border-b">
                      <td className="p-3">{c.msisdn || c.iccid}</td>
                      <td className="p-3">{c.carrier_name}</td>
                      <td className="whitespace-nowrap p-3">{formatDateTimeBR(c.deadline)}</td>
                      <td className="p-3">
                        <span
                          className={
                            (c.overdue_seconds > 0 ? "status-atrasado" : "status-em_cancelamento") +
                            " whitespace-nowrap rounded-full px-2 py-1 text-xs"
                          }
                        >
                          {c.overdue_seconds > 0 ? "Atrasada" : "No prazo"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 7. Financeiro — SOMENTE administrador */}
      {d?.is_admin && f && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Wallet className="h-5 w-5 text-muted-foreground" />
              Financeiro das linhas
            </h2>
            <Button asChild size="sm" variant="ghost">
              <Link to="/configuracoes">
                Preços <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                grupo: "estoque" as const, t: "Custo do estoque",
                v: reais(f.custo_estoque_cents),
                a: "Ativas e aguardando ativação, inclusive vinculadas",
                c: "text-slate-700 dark:text-slate-300",
                I: PackageX,
              },
              {
                grupo: "uso" as const, t: "Custo em uso",
                v: reais(f.custo_ativo_cents),
                a: "Ativas com cliente ou revendedor",
                c: "text-blue-700 dark:text-blue-400",
                I: Activity,
              },
              {
                grupo: "uso" as const, t: "Venda em uso",
                v: reais(f.venda_ativo_cents),
                a: "Valores de venda cadastrados nas linhas ativas vinculadas",
                c: "text-emerald-700 dark:text-emerald-400",
                I: PackageCheck,
              },
              {
                grupo: "uso" as const, t: "Lucro estimado em uso",
                v: reais(f.lucro_ativo_cents),
                a: "Venda menos custo das ativas vinculadas, incluindo cadastros incompletos",
                c:
                  f.lucro_ativo_cents >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400",
                I: CheckCircle2,
              },
            ].map(({ t, v, a, c, I, grupo }) => (
              <Card key={t}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight">{t}</p>
                      <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                        {a}
                      </p>
                    </div>
                    <I className={`h-5 w-5 shrink-0 ${c}`} />
                  </div>
                  <p className={`mt-3 text-2xl font-bold tabular-nums ${c}`}>{v}</p>
                  {details(grupo)}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Custo parado no estoque</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {reais(f.custo_livre_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Linhas prontas para vender que ainda não geram receita.
                </p>
                {details("livres")}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Cancelamentos</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {reais(f.taxa_cancelamento_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.cancelamentos_com_taxa}{" "}
                  {f.cancelamentos_com_taxa === 1 ? "linha" : "linhas"} ×{" "}
                  {reais(f.taxa_unitaria_cents)} · {f.substituicoes}{" "}
                  {f.substituicoes === 1 ? "substituição" : "substituições"} sem custo
                </p>
                {details("cancelamento")}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Reativações</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {reais(f.taxa_reativacao_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.reativacoes_com_taxa}{" "}
                  {f.reativacoes_com_taxa === 1 ? "linha reativada" : "linhas reativadas"} ×{" "}
                  {reais(f.taxa_reativacao_unitaria_cents)}
                </p>
                {details("reativacao")}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Faturas de revendedor</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {reais(f.fatura_revendedores_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.faturas_abertas} em aberto · {plural(f.revendedores_ativos, "revendedor ativo", "revendedores ativos")}
                </p>
              </CardContent>
            </Card>
          </div>

          {(f.linhas_sem_custo > 0 || f.vinculadas_sem_venda > 0) && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-sm">
                {f.linhas_sem_custo > 0 && (
                  <>
                    <strong>{f.linhas_sem_custo.toLocaleString("pt-BR")}</strong>{" "}
                    {f.linhas_sem_custo === 1 ? "linha" : "linhas"} sem custo cadastrado.{" "}
                  </>
                )}
                {f.vinculadas_sem_venda > 0 && (
                  <>
                    <strong>{f.vinculadas_sem_venda.toLocaleString("pt-BR")}</strong>{" "}
                    {f.vinculadas_sem_venda === 1 ? "linha em uso" : "linhas em uso"} sem valor de
                    venda.
                  </>
                )}{" "}
                Custos ausentes podem inflar o lucro e vendas ausentes podem reduzi-lo.
                <div className="flex flex-wrap gap-4">
                  {f.linhas_sem_custo > 0 && details("custo", "Revisar custos")}
                  {f.vinculadas_sem_venda > 0 && details("venda", "Revisar vendas")}
                </div>
              </AlertDescription>
            </Alert>
          )}
        </section>
      )}
    </div>
  );
}