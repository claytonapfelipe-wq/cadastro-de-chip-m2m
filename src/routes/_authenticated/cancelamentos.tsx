import { LineHistory } from "@/components/app/LineHistory";
import { reviewBatch, pendingCosts } from "@/lib/cancellation-review";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCheck,
  Mail,
  MailX,
  Search,
  Send,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelChipsBulkFn,
  cancellationBatchesFn,
  cancellationCandidatesFn,
} from "@/lib/api/suppliers.functions";
import { listSuppliersFn } from "@/lib/api/suppliers.functions";
import { formatDateTimeBR } from "@/lib/datetime";
import { ConferenceDialog, ConferenceHistory } from "@/components/app/ConferenceDialogs";
import { cn, plural } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Clock, ClipboardCheck, History } from "lucide-react";
import {
  cancelamentosPainelFn,
  pedidoLinhasFn,
  linhasEmCancelamentoFn,
} from "@/lib/api/reativacao.functions";
import { reais } from "@/lib/dashboard-rules";
import { MOTIVOS_CANCELAMENTO } from "@/lib/cancellation-reasons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/cancelamentos")({
  validateSearch: (raw): { iccid?: string } =>
    typeof raw["iccid"] === "string" && /^\d{1,32}$/.test(raw["iccid"]) ? { iccid: raw["iccid"] } : {},
  component: Cancelamentos,
  head: () => ({ meta: [{ title: "Cancelamentos | Carblock Rastreadores" }] }),
});

type StatusEmail = { rotulo: string; ok: boolean };
const STATUS_EMAIL: Record<string, StatusEmail> = {
  na_fila: { rotulo: "E-mail na fila", ok: true },
  nao_enviado: { rotulo: "Sem e-mail", ok: false },
  sem_email_cadastrado: { rotulo: "Fornecedor sem e-mail de cancelamento", ok: false },
  falhou: { rotulo: "E-mail falhou", ok: false },
};
const SEM_EMAIL: StatusEmail = { rotulo: "Sem e-mail", ok: false };

/** Linha em cancelamento vinda de `linhas_em_cancelamento`. */
type EsperandoLinha = {
  id: string;
  iccid: string;
  msisdn: string | null;
  fornecedor: string;
  operadora: string;
  sent_at: string | null;
  conferir_em: string | null;
  ja_podia_conferir: boolean;
  dias_esperando: number;
  revision: number;
  purchase_date: string | null;
  activation_date: string | null;
  activation_deadline: string | null;
  status: string;
  alert_key: string;
};

function Cancelamentos() {
  const qc = useQueryClient();
  const lista = useServerFn(listSuppliersFn);
  const candidatos = useServerFn(cancellationCandidatesFn);
  const lotes = useServerFn(cancellationBatchesFn);
  const enviar = useServerFn(cancelChipsBulkFn);

  const [supplier, setSupplier] = useState("");
  const [carrier, setCarrier] = useState("");
  const { iccid } = Route.useSearch();
  const [q, setQ] = useState(iccid ?? "");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [nota, setNota] = useState("");
  const [motivo, setMotivo] = useState("");
  const [outroMotivo, setOutroMotivo] = useState("");
  const motivoValido = Boolean(motivo) && (motivo !== "Outro motivo" || outroMotivo.trim().length > 0);
  const [comEmail, setComEmail] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  // conferir o cancelamento sem sair desta aba (19/12/2026, pedido do dono)
  const [conferindo, setConferindo] = useState<EsperandoLinha | null>(null);
  const [historicoLinha, setHistoricoLinha] = useState<EsperandoLinha | null>(null);

  const sup = useQuery({ queryKey: ["fornecedores"], queryFn: () => lista() });

  const painel = useServerFn(cancelamentosPainelFn);
  const linhasDoPedido = useServerFn(pedidoLinhasFn);
  const emCancelamento = useServerFn(linhasEmCancelamentoFn);
  const [pedidoAberto, setPedidoAberto] = useState<string | null>(null);

  const p = useQuery({
    queryKey: ["cancel-painel"],
    queryFn: () => painel({}),
    refetchInterval: 60_000,
  });
  const esperando = useQuery({
    queryKey: ["linhas-em-cancelamento"],
    queryFn: () => emCancelamento({}),
    refetchInterval: 60_000,
  });
  const detalhe = useQuery({
    queryKey: ["pedido-linhas", pedidoAberto],
    queryFn: () => linhasDoPedido({ data: { batch: pedidoAberto! } }),
    enabled: Boolean(pedidoAberto),
  });
  const cand = useQuery({
    queryKey: ["cancel-candidatos", supplier, carrier, q],
    queryFn: () =>
      candidatos({ data: { supplier: supplier, carrier: carrier, q: q } }),
    staleTime: 15000,
  });
  const historico = useQuery({
    queryKey: ["cancel-lotes"],
    queryFn: () => lotes(),
    staleTime: 15000,
  });

  const linhas = cand.data ?? [];
  const operadoras = (sup.data?.carriers ?? []).filter((c: { active: boolean }) => c.active);
  const batch = reviewBatch(linhas, marcados);
  const fornecedorMarcado = batch.supplier;
  const fornecedorAtual = sup.data?.suppliers.find(s => s.id === fornecedorMarcado);
  const emailCancel = fornecedorAtual?.cancellation_email;
  const disponiveis = linhas.filter(l => l.available);
  const emUso = linhas.length - disponiveis.length;
  const selecionadas = batch.selected;
  const todasMarcadas = batch.valid && selecionadas.length === batch.eligible.length;
  const valid = batch.valid && !cand.isFetching && !cand.isError;
  const [dueOnly, setDueOnly] = useState(false);
  const [filter, setFilter] = useState("");
  const waiting = (esperando.data ?? []).filter(l =>
    (!dueOnly || l.ja_podia_conferir) &&
    [l.fornecedor,l.msisdn,l.iccid,l.operadora].some(v => v?.toLowerCase().includes(filter.trim().toLowerCase())));
  const costs = pendingCosts(waiting);

  function alternar(id: string) {
    setMarcados((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  function marcarTodas() {
    if (!batch.canSelectAll) return;
    if (todasMarcadas) setMarcados(new Set());
    else setMarcados(new Set(batch.eligible.map((l) => l.id)));
  }

  const pedido = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!valid || !motivoValido) throw new Error("Revise as linhas e o motivo antes de enviar.");
      return enviar({
        data: {
          chip_ids: selecionadas.map(l => l.id),
          reason: motivo,
          custom_reason: motivo === "Outro motivo" ? outroMotivo.trim() : null,
          note: nota.trim() || null,
          send_email: comEmail && !!emailCancel,
        },
      });
    },
    onSuccess: (r) => {
      toast.success(
        `${plural(r.linhas, "linha enviada", "linhas enviadas")} para cancelamento${
          r.email_status === "na_fila" ? " — e-mail colocado na fila de envio." : "."
        }`,
      );
      if (r.linhas !== marcados.size)
        toast.warning(`Foram registradas ${r.linhas} de ${marcados.size} linhas. Confira o pedido antes de tentar novamente.`);
      if (comEmail && r.email_status !== "na_fila")
        toast.warning("Pedido registrado sem envio de e-mail. Confira o histórico antes de contatar o fornecedor.");
      setMarcados(new Set());
      setNota("");
      setMotivo("");
      setOutroMotivo("");
      setConfirmar(false);
      atualizarIndicadoresDeChips(qc);
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar o cancelamento."),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Cancelamento de linhas</h1>
        <p className="text-sm text-muted-foreground">
          Peça o cancelamento de várias linhas de uma vez. A linha sai na hora dos ativos e vai
          para a conferência de 72h — com o registro de quem pediu.
        </p>
      </div>

      {p.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Falha ao consultar o painel de cancelamentos. Para não mostrar zeros falsos,
            os números estão temporariamente indisponíveis.
            <Button variant="outline" size="sm" className="ml-2" onClick={() => void p.refetch()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {esperando.isError && (
        <Alert variant="destructive"><AlertDescription>
          Não foi possível atualizar a lista de linhas em cancelamento.
          <Button variant="outline" size="sm" className="ml-2" onClick={() => void esperando.refetch()}>
            Atualizar lista
          </Button>
        </AlertDescription></Alert>
      )}

      {/* dashboard: os quatro números que o dono pediu, e mais o que ajuda a decidir */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Aguardando cancelamento",
            valor: p.data?.aguardando_cancelamento ?? 0,
            sub: p.data?.aguardando_prazo_vencido
              ? `${plural(p.data.aguardando_prazo_vencido, "linha já", "linhas já")} pode conferir`
              : "todas dentro do prazo",
            alerta: Boolean(p.data?.aguardando_prazo_vencido),
            cls: "text-amber-700 dark:text-amber-400",
          },
          {
            label: "Canceladas",
            valor: p.data?.canceladas ?? 0,
            sub: p.data?.canceladas_30d
              ? `${plural(p.data.canceladas_30d, "linha nos últimos 30 dias", "linhas nos últimos 30 dias")}`
              : "nenhuma nos últimos 30 dias",
            alerta: false,
            cls: "",
          },
          {
            label: "Pendentes de ativação",
            valor: p.data?.pendentes_ativacao ?? 0,
            sub: p.data?.pendentes_ativacao_prazo_vencido
              ? `${plural(p.data.pendentes_ativacao_prazo_vencido, "fora do prazo", "fora do prazo")}`
              : "todas dentro do prazo",
            alerta: Boolean(p.data?.pendentes_ativacao_prazo_vencido),
            cls: "text-primary",
          },
          {
            label: "Disponíveis para reativar",
            valor: p.data?.disponiveis_reativacao ?? 0,
            sub: p.data?.reativacao_solicitada
              ? `${plural(p.data.reativacao_solicitada, "reativação pedida", "reativações pedidas")}`
              : "nenhuma pedida",
            alerta: false,
            cls: "",
            link: true,
          },
        ].map(({ label, valor, sub, alerta, cls, link }) => (
          <Card key={label} className={alerta ? "border-amber-300/70 dark:border-amber-900/50" : ""}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className={"mt-2 text-3xl font-bold tabular-nums " + cls}>
                {p.isPending || p.isError ? "—" : valor.toLocaleString("pt-BR")}
              </p>
              <p
                className={
                  "mt-1 text-[11px] " +
                  (alerta ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground")
                }
              >
                {p.isPending || p.isError ? "" : sub}
              </p>
              {link && valor > 0 && (
                <a
                  href="/reativacao"
                  className="mt-1 inline-block text-[11px] font-semibold underline underline-offset-2"
                >
                  abrir reativação
                </a>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* filtros */}
      <Card>
        <CardContent className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Fornecedor</Label>
              <Select
                value={supplier || "todos"}
                onValueChange={(v) => {
                  setSupplier(v === "todos" ? "" : v);
                  setMarcados(new Set());
                }}
                disabled={!!fornecedorMarcado && !supplier}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os fornecedores</SelectItem>
                  {(sup.data?.suppliers ?? []).map((s: { id: string; company_name: string }) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.company_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Operadora</Label>
              <Select value={carrier || "todas"} onValueChange={(v) => { setMarcados(new Set()); setCarrier(v === "todas" ? "" : v); }}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as operadoras</SelectItem>
                  {operadoras.map((c: { id: string; name: string }) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cb-busca">Buscar linha ou ICCID</Label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="cb-busca"
                  className="pl-9"
                  placeholder="Digite parte do número"
                  value={q}
                  onChange={(e) => { setMarcados(new Set()); setQ(e.target.value); }}
                />
              </div>
            </div>
          </div>

          {marcados.size > 0 && !batch.valid && !cand.isFetching && (
            <p role="alert">A disponibilidade mudou. Limpe a seleção e revise as linhas.</p>
          )}
          {marcados.size > 0 && (
            <Button variant="link" onClick={() => setMarcados(new Set())}>Limpar seleção</Button>
          )}
          {!batch.canSelectAll && disponiveis.length > 0 && (
            <p className="text-sm">Para marcar todas, escolha um fornecedor e filtre até 500 linhas.</p>
          )}
          {fornecedorMarcado && !supplier && (
            <Alert className="mt-3">
              <Truck className="h-4 w-4" />
              <AlertDescription className="text-sm">
                Você marcou linhas de <strong>{selecionadas[0]?.supplier_name}</strong>. Um pedido
                é sempre de um fornecedor só — desmarque para trocar.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* lista */}
      <Card>
        <CardContent className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="font-semibold">Linhas que podem ser canceladas</h2>
              <Badge variant="outline" className="tabular-nums">
                {disponiveis.length}
              </Badge>
              {emUso > 0 && (
                <span className="text-xs text-muted-foreground">
                  + {plural(emUso, "linha em uso", "linhas em uso")} — desvincule antes de cancelar
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={marcarTodas} disabled={!batch.canSelectAll}>
                {todasMarcadas ? "Desmarcar todas" : "Marcar todas"}
              </Button>
              <Button
                size="sm"
                disabled={!valid || pedido.isPending}
                onClick={() => { setComEmail(false); setConfirmar(true); }}
              >
                <Send className="mr-1.5 h-4 w-4" />
                Cancelar {marcados.size > 0 ? plural(marcados.size, "selecionada", "selecionadas") : "nenhuma selecionada"}
              </Button>
            </div>
          </div>

          {cand.isPending ? (
            <Skeleton className="h-64 rounded-lg" />
          ) : linhas.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhuma linha encontrada com esse filtro. A busca cobre as linhas ativas,
              aguardando ativação e inativas de todos os fornecedores.
            </p>
          ) : (
            <div className="max-h-[28rem] overflow-x-auto overflow-y-auto rounded-lg border">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="w-10 p-2">
                      <Checkbox
                        checked={todasMarcadas} disabled={!batch.canSelectAll}
                        onCheckedChange={marcarTodas}
                        aria-label="Marcar todas"
                      />
                    </th>
                    <th className="p-2">Linha</th>
                    <th className="p-2">ICCID</th>
                    <th className="p-2">Operadora</th>
                    <th className="p-2">Fornecedor</th>
                    <th className="p-2">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    // em uso: aparece, mas não dá para marcar
                    const emUsoLinha = l.available === false;
                    const travada =
                      emUsoLinha || (marcados.size >= 500 && !marcados.has(l.id)) || (!!fornecedorMarcado && fornecedorMarcado !== l.supplier_id);
                    return (
                      <tr
                        key={l.id}
                        className={cn("border-b", travada && "opacity-40")}
                        onClick={() => !travada && alternar(l.id)}
                      >
                        <td className="p-2" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={marcados.has(l.id)}
                            disabled={travada}
                            onCheckedChange={() => alternar(l.id)}
                            aria-label={`Marcar ${l.msisdn ?? l.iccid}`}
                          />
                        </td>
                        <td className="p-2">{l.msisdn || "—"}</td>
                        <td className="p-2 font-mono text-xs"><LineHistory line={l} /></td>
                        <td className="p-2">{l.carrier_name}</td>
                        <td className="p-2 text-xs text-muted-foreground">{l.supplier_name}</td>
                        <td className="p-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="secondary" className="text-[10px]">
                              {l.status === "ativo"
                                ? "Ativa"
                                : l.status === "inativo"
                                  ? "Inativa"
                                  : "Aguardando ativação"}
                            </Badge>
                            {l.holder_name && (
                              <Badge variant="outline" className="text-[10px]">
                                {l.holder_name}
                              </Badge>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* histórico */}
      <Card>
        <CardContent className="p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <CheckCheck className="h-4 w-4 text-muted-foreground" />
            Pedidos de cancelamento
          </h2>
          {historico.isPending ? (
            <Skeleton className="h-32 rounded-lg" />
          ) : !historico.data?.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum pedido de cancelamento feito ainda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="p-2">Quando</th>
                    <th className="p-2">Fornecedor</th>
                    <th className="p-2 text-right">Linhas</th>
                    <th className="p-2 text-right">Confirmadas</th>
                    <th className="p-2 text-right">Aguardando</th>
                    <th className="p-2">Conferir em</th>
                    <th className="p-2">Quem pediu</th>
                    <th className="p-2">E-mail</th>
                  </tr>
                </thead>
                <tbody>
                  {historico.data.map((b) => {
                    const es = STATUS_EMAIL[b.email_status] ?? SEM_EMAIL;
                    return (
                      <tr key={b.id} className="border-b">
                        <td className="whitespace-nowrap p-2 text-xs">
                          {formatDateTimeBR(b.asked_at)}
                        </td>
                        <td className="p-2">{b.supplier_name}</td>
                        <td className="p-2 text-right font-semibold tabular-nums">
                          {b.total_lines}
                        </td>
                        <td className="p-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                          {b.confirmadas}
                        </td>
                        <td className="p-2 text-right tabular-nums text-amber-700 dark:text-amber-400">
                          {b.aguardando}
                        </td>
                        <td className="p-2">
                          {b.aguardando > 0 ? (
                            <button
                              type="button"
                              onClick={() => setPedidoAberto(pedidoAberto === b.id ? null : b.id)}
                              className="text-xs font-semibold text-amber-700 underline underline-offset-2 hover:no-underline dark:text-amber-400"
                            >
                              {pedidoAberto === b.id ? "fechar linhas" : "ver as linhas"}
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">tudo conferido</span>
                          )}
                        </td>
                        <td className="p-2 text-xs">{b.asked_by_name ?? "—"}</td>
                        <td className="p-2">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-[11px]",
                              es.ok
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {es.ok ? <Mail className="h-3 w-3" /> : <MailX className="h-3 w-3" />}
                            {es.rotulo}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* As linhas do pedido escolhido: linha, ICCID e quando conferir. */}
          {pedidoAberto && (
            <div className="mt-4 rounded-lg border bg-muted/30 p-3">
              <h3 className="mb-2 text-sm font-semibold">Linhas deste pedido</h3>
              {detalhe.isPending ? (
                <Skeleton className="h-24 rounded-lg" />
              ) : !detalhe.data?.length ? (
                <p className="text-sm text-muted-foreground">Este pedido não tem linhas.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="p-2">Linha</th>
                        <th className="p-2">ICCID</th>
                        <th className="p-2">Situação</th>
                        <th className="p-2">Conferir em</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detalhe.data.map((l) => (
                        <tr key={l.id} className="border-b last:border-0">
                          <td className="whitespace-nowrap p-2 font-medium tabular-nums">
                            {l.msisdn ?? "—"}
                          </td>
                          <td className="break-all p-2 text-xs tabular-nums"><LineHistory line={l} /></td>
                          <td className="whitespace-nowrap p-2">
                            <span
                              className={
                                "text-xs font-semibold " +
                                (l.status === "em_cancelamento"
                                  ? l.ja_podia_conferir
                                    ? "text-amber-700 dark:text-amber-400"
                                    : "text-muted-foreground"
                                  : l.status === "cancelado"
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-primary")
                              }
                            >
                              {l.status_label}
                              {["cancelado","reativacao_solicitada"].includes(l.status) && (
                                <Link className="block text-primary underline" to="/reativacao" search={{iccid:l.iccid}}>Ver reativação</Link>
                              )}
                            </span>
                          </td>
                          <td className="whitespace-nowrap p-2 text-xs">
                            {l.status === "em_cancelamento" && l.conferir_em ? (
                              l.ja_podia_conferir ? (
                                <span className="font-semibold text-amber-700 dark:text-amber-400">
                                  Já pode conferir {l.conferir_em && "desde " + formatDateTimeBR(l.conferir_em)}
                                </span>
                              ) : (
                                formatDateTimeBR(l.conferir_em)
                              )
                            ) : l.conferido_em ? (
                              formatDateTimeBR(l.conferido_em)
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Linhas aguardando o fornecedor. A maioria veio da importação, não de um
          pedido feito pela tela — por isso aparecem aqui, com o prazo de
          conferência de cada uma. */}
      <Card>
        <CardContent className="p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <Clock className="h-4 w-4 text-muted-foreground" />
            Linhas aguardando o fornecedor
            {esperando.data?.length ? (
              <Badge variant="secondary">{esperando.data.length}</Badge>
            ) : null}
          </h2>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input className="max-w-sm" aria-label="Filtrar conferências" placeholder="Fornecedor, operadora, linha ou ICCID" value={filter} onChange={e => setFilter(e.target.value)} />
            <Button variant={dueOnly ? "default" : "outline"} aria-pressed={dueOnly} onClick={() => setDueOnly(!dueOnly)}>Só as que já posso conferir</Button>
          </div>
          {(esperando.data?.length ?? 0) >= 500 && <p className="text-xs">Filtro limitado às 500 linhas carregadas.</p>}
          {!esperando.isError && waiting.length > 0 && (
            <p className="mb-3 text-sm">
              {plural(waiting.length,"linha")} · {costs.missing < waiting.length && <>
                Custo conhecido {reais(costs.known)} · Custo conhecido das linhas já liberadas para conferência {reais(costs.due)}.
              </>}
              {" "}Valores de referência para conferir a fatura. {costs.missing > 0 && plural(costs.missing,"linha") + " sem custo disponível."}

            </p>
          )}
          {esperando.isError ? <p>Conferências indisponíveis.</p> : esperando.isPending ? (
            <Skeleton className="h-24 rounded-lg" />
          ) : !waiting.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma linha para os filtros atuais.
            </p>
          ) : (
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="p-2">Linha</th>
                    <th className="p-2">ICCID</th>
                    <th className="p-2">Fornecedor</th>
                    <th className="p-2">Pedido e custo</th>
                    <th className="p-2">Conferir em</th>
                    <th className="p-2 text-right">Cancelamento</th>
                  </tr>
                </thead>
                <tbody>
                  {waiting.map((l) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap p-2 font-medium tabular-nums">
                        {l.msisdn ?? "—"}
                      </td>
                      <td className="break-all p-2 text-xs tabular-nums"><LineHistory line={l} /></td>
                      <td className="whitespace-nowrap p-2 text-xs">
                        {l.fornecedor}
                        <span className="block text-muted-foreground">{l.operadora}</span>
                      </td>
                      <td className="whitespace-nowrap p-2 text-xs">
                        {l.sent_at ? formatDateTimeBR(l.sent_at) : "—"}
                        <span className="block">{l.cost_cents == null ? "Custo pendente" : reais(l.cost_cents)}</span>
                      </td>
                      <td className="whitespace-nowrap p-2 text-xs">
                        {l.ja_podia_conferir ? (
                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                            Já pode conferir {l.conferir_em && "desde " + formatDateTimeBR(l.conferir_em)}
                          </span>
                        ) : l.conferir_em ? (
                          formatDateTimeBR(l.conferir_em)
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="whitespace-nowrap p-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant={l.ja_podia_conferir ? "default" : "outline"}
                            className="h-7 text-xs"
                            onClick={() => setConferindo(l)}
                          >
                            <ClipboardCheck className="mr-1 h-3.5 w-3.5" />
                            Conferir
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Histórico de conferências"
                            aria-label={`Histórico de ${l.msisdn ?? l.iccid}`}
                            onClick={() => setHistoricoLinha(l)}
                          >
                            <History className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Conferir a linha aqui mesmo: confirmar cancelado, não cancelado ou
          reativação — mesma função da aba de Conferências. */}
      {conferindo && (
        <ConferenceDialog
          chip={{
            id: conferindo.id,
            iccid: conferindo.iccid,
            revision: conferindo.revision,
            purchase_date: conferindo.purchase_date,
            deadline: conferindo.conferir_em,
          }}
          onClose={() => setConferindo(null)}
          onSaved={() => {
            setConferindo(null);
            atualizarIndicadoresDeChips(qc);
            toast.success("Conferência registrada.");
          }}
        />
      )}

      {historicoLinha && (
        <ConferenceHistory
          chip={{ id: historicoLinha.id, iccid: historicoLinha.iccid, revision: historicoLinha.revision }}
          onClose={() => setHistoricoLinha(null)}
        />
      )}

      {/* confirmação */}
      <Dialog open={confirmar} onOpenChange={open => {if (!pedido.isPending) setConfirmar(open)}}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto max-w-md">
          <DialogHeader>
            <DialogTitle>
              Cancelar {plural(marcados.size, "linha")} de {selecionadas[0]?.supplier_name ?? "—"}?
            </DialogTitle>
            <DialogDescription>
              Primeiro solicite o cancelamento à operadora. Após confirmar o envio, confira em 72 horas úteis. O pedido fica
              registrado no seu nome.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {!batch.valid && <p role="alert">A seleção mudou. Volte e revise as linhas.</p>}
            <ul className="max-h-32 overflow-y-auto text-xs tabular-nums">
              {selecionadas.map(l => <li key={l.id}>{l.msisdn || "Sem número"} · ICCID {l.iccid}</li>)}
            </ul>
            {emailCancel ? (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="text-sm font-medium">
                  Deseja enviar também um e-mail ao fornecedor?
                </p>
                <p className="text-xs text-muted-foreground">
                  Vai para {emailCancel} (setor de cancelamento de{" "}
                  {selecionadas[0]?.supplier_name ?? "o fornecedor"}).
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={comEmail ? "default" : "outline"}
                    onClick={() => setComEmail(true)}
                    aria-pressed={comEmail}
                  >
                    <Mail className="mr-1.5 h-4 w-4" /> Sim, enviar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={comEmail ? "outline" : "default"}
                    onClick={() => setComEmail(false)}
                    aria-pressed={!comEmail}
                  >
                    <MailX className="mr-1.5 h-4 w-4" /> Não, só registrar
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {comEmail
                    ? "O e-mail é adicional. Evite duplicar um pedido já enviado pelo mesmo canal."
                    : "O pedido fica registrado só aqui no sistema, sem avisar o fornecedor."}
                </p>
              </div>
            ) : (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-sm">
                  Este fornecedor não tem e-mail de cancelamento cadastrado. Você pode cadastrar em
                  Fornecedores. Sem ele, o pedido fica só registrado no sistema.
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="cb-motivo">Motivo do cancelamento <span className="text-destructive">*</span></Label>
              <Select value={motivo} onValueChange={(value) => { setMotivo(value); setOutroMotivo(""); }}>
                <SelectTrigger id="cb-motivo" aria-label="Motivo do cancelamento obrigatório">
                  <SelectValue placeholder="Selecione o motivo obrigatório" />
                </SelectTrigger>
                <SelectContent>
                  {MOTIVOS_CANCELAMENTO.map((item) => (
                    <SelectItem key={item} value={item}>{item}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {motivo === "Outro motivo" && (
                <div className="space-y-1.5">
                  <Label htmlFor="cb-outro-motivo">Descreva o motivo <span className="text-destructive">*</span></Label>
                  <Textarea
                    id="cb-outro-motivo"
                    rows={2}
                    maxLength={200}
                    required
                    placeholder="Descreva o motivo do cancelamento"
                    value={outroMotivo}
                    onChange={(e) => setOutroMotivo(e.target.value)}
                    aria-invalid={!outroMotivo.trim()}
                  />
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Obrigatório para registrar o pedido. Aparece no histórico e no e-mail, quando enviado.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cb-nota">Observação adicional (opcional)</Label>
              <Textarea
                id="cb-nota"
                rows={3}
                maxLength={1000}
                placeholder="Ex.: pedido da Monique, referente à fatura de dezembro"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={pedido.isPending} onClick={() => setConfirmar(false)}>
              Voltar
            </Button>
            <Button
              variant="destructive"
              onClick={() => pedido.mutate()}
              disabled={pedido.isPending || !motivoValido || !valid}
            >
              {pedido.isPending
                ? "Enviando…"
                : comEmail && emailCancel
                  ? "Confirmar e enviar e-mail"
                  : "Confirmar sem enviar e-mail"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}