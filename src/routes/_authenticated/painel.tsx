import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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
  RotateCcw,
  Send,
  ShieldOff,
  Store,
  Truck,
  Undo2,
  Wallet,
} from "lucide-react";
import { dashboardGeralFn } from "@/lib/api/suppliers.functions";
import { conferencesFn } from "@/lib/api/conferences.functions";
import { chipFilterSchema } from "@/lib/chip-rules";
import { conferenceFilter } from "@/lib/conference-rules";
import { reais, estoquePorFornecedor } from "@/lib/dashboard-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { StockAlerts } from "@/components/app/StockAlerts";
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
          : "grid grid-cols-2 gap-3 lg:grid-cols-3"
      }
    >
      {cartoes.map(({ titulo, ajuda, valor, Icone, cor, fundo, borda, to, busca }) => {
        const zero = valor === 0;
        const corpo = (
          <Card
            className={`h-full border transition-shadow hover:shadow-md ${
              zero ? "bg-card" : `${borda} ${fundo}`
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p
                    className={`text-sm font-semibold leading-tight ${
                      zero ? "text-muted-foreground" : ""
                    }`}
                  >
                    {titulo}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{ajuda}</p>
                </div>
                <Icone className={`h-5 w-5 shrink-0 ${zero ? "text-muted-foreground" : cor}`} />
              </div>
              <p
                className={`mt-3 text-3xl font-bold tabular-nums ${
                  zero ? "text-muted-foreground" : cor
                }`}
              >
                {valor.toLocaleString("pt-BR")}
              </p>
            </CardContent>
          </Card>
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
/* Página                                                                 */
/* ---------------------------------------------------------------------- */

function Painel() {
  const { me } = Route.useRouteContext();
  const getDash = useServerFn(dashboardGeralFn);
  const getConf = useServerFn(conferencesFn);

  const dash = useQuery({
    queryKey: ["dashboard-geral"],
    queryFn: () => getDash(),
    refetchInterval: 60000,
  });
  const pendentes = useQuery({
    queryKey: ["dashboard", "conferences"],
    queryFn: () => getConf({ data: conferenceFilter.parse({}) }),
    refetchInterval: 60000,
  });

  const d = dash.data;
  const fornecedores = d ? estoquePorFornecedor(d.estoque) : [];
  const f = d?.financeiro;

  return (
    <div className="space-y-6">
      {/* 1. identificação */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Cadastro de Chips M2M
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          Olá, {me.full_name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {d?.is_admin
            ? "Visão completa da operação, com os valores."
            : "Acompanhe o estoque, as tarefas e os cancelamentos da equipe."}
        </p>
      </div>

      {/* 2. acesso rápido — antes de qualquer número, como pediu */}
      <Atalhos />

      {/* 3. alertas do sistema */}
      <StockAlerts />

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

      {/* 4. o que realmente temos: estoque aberto por fornecedor */}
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
                          {g.operadoras.length} operadora(s)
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

      {/* 5. tarefas e cancelamentos */}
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
              {(d?.tarefas.concluidas_semana ?? 0).toLocaleString("pt-BR")} concluída(s) nos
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
              {(d?.cancelamento.processos ?? 0).toLocaleString("pt-BR")} processo(s) aguardando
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
                  ? `${pendentes.data.pending} pendente(s) · ${pendentes.data.overdue} atrasada(s)`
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
                t: "Custo do estoque",
                v: reais(f.custo_estoque_cents),
                a: "Linhas ativas e aguardando, paradas",
                c: "text-slate-700 dark:text-slate-300",
                I: PackageX,
              },
              {
                t: "Custo em uso",
                v: reais(f.custo_ativo_cents),
                a: "Linhas com cliente ou revendedor",
                c: "text-blue-700 dark:text-blue-400",
                I: Activity,
              },
              {
                t: "Venda em uso",
                v: reais(f.venda_ativo_cents),
                a: "O que essas linhas rendem",
                c: "text-emerald-700 dark:text-emerald-400",
                I: PackageCheck,
              },
              {
                t: "Lucro em uso",
                v: reais(f.lucro_ativo_cents),
                a: "Venda menos custo",
                c:
                  f.lucro_ativo_cents >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400",
                I: CheckCircle2,
              },
            ].map(({ t, v, a, c, I }) => (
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
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Cancelamentos e reativações</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {reais(f.taxa_cancelamento_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.cancelamentos_com_taxa} linha(s) com taxa · {f.substituicoes} substituição(ões)
                  sem custo
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Faturas de revendedor</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {reais(f.fatura_revendedores_cents)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.faturas_abertas} em aberto · {f.revendedores_ativos} revendedor(es) ativo(s)
                </p>
              </CardContent>
            </Card>
          </div>

          {(f.linhas_sem_custo > 0 || f.linhas_sem_venda > 0) && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-sm">
                {f.linhas_sem_custo > 0 && (
                  <>
                    <strong>{f.linhas_sem_custo.toLocaleString("pt-BR")}</strong> linha(s) sem
                    custo cadastrado.{" "}
                  </>
                )}
                {f.linhas_sem_venda > 0 && (
                  <>
                    <strong>{f.linhas_sem_venda.toLocaleString("pt-BR")}</strong> sem valor de
                    venda.
                  </>
                )}{" "}
                Enquanto isso o lucro aparece menor do que é de verdade.
                <Button asChild size="sm" variant="outline" className="ml-2">
                  <Link to="/configuracoes">Preencher</Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </section>
      )}
    </div>
  );
}