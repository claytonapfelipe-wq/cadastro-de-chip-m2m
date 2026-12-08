import { ExportDialog } from "@/components/app/ExportDialog";
import { createFileRoute, Link, type SearchSchemaInput } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient, useQuery } from "@tanstack/react-query";
import { Spinner } from "@/components/app/Loading";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { History, ClipboardCheck, RefreshCw } from "lucide-react";
import { conferencesFn } from "@/lib/api/conferences.functions";
import { chipOptionsFn } from "@/lib/api/chips.functions";
import { conferenceFilter, type ConferenceRow } from "@/lib/conference-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { setAlertBadge } from "@/lib/pwa";
import { can } from "@/lib/user-rules";
import { ConferenceDialog, ConferenceHistory } from "@/components/app/ConferenceDialogs";
import { CancellationAttemptsPanel } from "@/components/app/CancellationAttemptsPanel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
const query = (f: ReturnType<typeof conferenceFilter.parse>) =>
  queryOptions({ queryKey: ["conferences", f], queryFn: () => conferencesFn({ data: f }) });
export const Route = createFileRoute("/_authenticated/conferencias")({
  validateSearch: (s: Record<string, unknown> & SearchSchemaInput) => {
    const r = conferenceFilter.safeParse({ ...s, page: Number(s["page"] ?? 0) });
    return r.success ? r.data : conferenceFilter.parse({});
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(query(deps)),
  pendingComponent: () => <Spinner label="Carregando conferências…" />,
  head: () => ({
    meta: [
      { title: "Conferências | CarBlock Chips M2M" },
      { name: "description", content: "Conferências de cancelamentos e prazos em dias úteis." },
      { property: "og:title", content: "Conferências | CarBlock Chips M2M" },
      {
        property: "og:description",
        content: "Cancelamentos pendentes, feriados e histórico CarBlock.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConferencesPage,
});
function ConferencesPage() {
  const f = Route.useSearch(),
    navigate = Route.useNavigate(),
    { me } = Route.useRouteContext(),
    qc = useQueryClient(),
    q = useSuspenseQuery(query(f)),
    load = useServerFn(chipOptionsFn),
    options = useQuery({ queryKey: ["chip-options"], queryFn: () => load() });
  const [selected, setSelected] = useState<ConferenceRow | null>(null),
    [history, setHistory] = useState<ConferenceRow | null>(null),
    [attempts, setAttempts] = useState<ConferenceRow | null>(null);
  // Selo numerico no icone do app com as conferencias vencidas.
  // Onde o navegador nao suporta (iOS < 16.4), a chamada e ignorada.
  useEffect(() => {
    void setAlertBadge(q.data.overdue);
  }, [q.data.overdue]);
  const patch = (p: Partial<typeof f>) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...p, page: p.page ?? 0 }), replace: true });
  const refresh = () => {
    for (const k of ["conferences", "chips", "chip-history", "conference-history", "auditoria"])
      qc.invalidateQueries({ queryKey: [k] });
  };
  const actions = (c: ConferenceRow) => (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" onClick={() => setSelected(c)}>
        <ClipboardCheck className="mr-1 h-4 w-4" />
        Conferir
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Histórico de conferências" aria-label="Histórico de conferências"
        onClick={() => setHistory(c)}
      >
        <History className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Tentativas de cancelamento" aria-label="Tentativas de cancelamento"
        onClick={() => setAttempts(c)}
      >
        <RefreshCw className="h-4 w-4" />
      </Button>
    </div>
  );
  const time = (c: ConferenceRow) => (
    <div>
      <Badge className={c.overdue_seconds > 0 ? "status-atrasado" : "status-em_cancelamento"} variant={c.overdue_seconds > 0 ? "destructive" : "secondary"}>
        {c.overdue_seconds > 0
          ? `Conferência atrasada · ${(c.overdue_seconds / 3600).toFixed(1)}h úteis`
          : `${(c.remaining_seconds / 3600).toFixed(1)}h úteis restantes`}
      </Badge>
      <div className="mt-1 text-xs">{formatDateTimeBR(c.deadline)}</div>
    </div>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between gap-3">
        <h1 className="text-2xl font-bold">Conferências</h1><ExportDialog module="conferencias" filter={f}/>
        <div className="flex gap-2">
          {can(me.role, "feriados.gerenciar") && (
            <Button variant="outline" asChild>
              <Link to="/feriados">Feriados</Link>
            </Button>
          )}
          <Button size="icon" variant="outline" title="Atualizar prazos" onClick={refresh}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground">Em cancelamento</div>
          <div className="text-2xl font-bold">{q.data.pending}</div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="text-xs text-muted-foreground">Atrasados</div>
          <div className="text-2xl font-bold text-destructive">{q.data.overdue}</div>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        72 horas úteis: 24 horas por dia útil, sem sábados, domingos e feriados nacionais.
        Calendário revisão {q.data.calendarRevision}; alterações recalculam prazos pendentes.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          aria-label="Buscar conferências"
          placeholder="Linha, ICCID ou IMEI"
          maxLength={100}
          value={f.q}
          onChange={(e) => patch({ q: e.target.value })}
        />
        <Select value={f.status} onValueChange={(v) => patch({ status: v as typeof f.status })}>
          <SelectTrigger aria-label="Prazo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os prazos</SelectItem>
            <SelectItem value="atrasados">Atrasados</SelectItem>
            <SelectItem value="no_prazo">No prazo</SelectItem>
          </SelectContent>
        </Select>
        <Select value={f.sort} onValueChange={(v) => patch({ sort: v as typeof f.sort })}>
          <SelectTrigger aria-label="Ordenação">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="prazo">Prazo crescente</SelectItem>
            <SelectItem value="envio_desc">Envio recente</SelectItem>
            <SelectItem value="linha">Linha crescente</SelectItem>
          </SelectContent>
        </Select>
        {(["carrier", "supplier"] as const).map((k) => (
          <Select
            key={k}
            value={f[k] || "todos"}
            onValueChange={(v) => patch({ [k]: v === "todos" ? "" : v })}
          >
            <SelectTrigger aria-label={k === "carrier" ? "Operadora" : "Fornecedor"}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">
                {k === "carrier" ? "Todas as operadoras" : "Todos os fornecedores"}
              </SelectItem>
              {(k === "carrier"
                ? options.data?.carriers.map((c) => ({ id: c.id, name: c.name }))
                : options.data?.suppliers.map((s) => ({ id: s.id, name: s.company_name }))
              )?.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      </div>
      {!q.data.rows.length && (
        <p className="border-y py-14 text-center text-muted-foreground">
          Nenhum cancelamento pendente encontrado.
        </p>
      )}
      <div className="hidden overflow-auto rounded-lg border lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "Linha / ICCID",
                "Operadora / Fornecedor",
                "Envio",
                "Tempo útil / Prazo",
                "Ações",
              ].map((l) => (
                <TableHead key={l}>{l}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <div>{c.msisdn ?? "—"}</div>
                  <div className="font-mono text-xs">{c.iccid}</div>
                </TableCell>
                <TableCell>
                  {c.carrier_name}
                  <div className="text-xs text-muted-foreground">{c.supplier_name}</div>
                </TableCell>
                <TableCell>{formatDateTimeBR(c.cancellation_sent_at)}</TableCell>
                <TableCell>{time(c)}</TableCell>
                <TableCell>{actions(c)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
        {q.data.rows.map((c) => (
          <div key={c.id} className="min-w-0 rounded-lg border bg-card p-4">
            <div className="break-all font-semibold">
              {c.msisdn ?? "Sem linha"} · {c.iccid}
            </div>
            <div className="my-2 text-sm">
              {c.carrier_name} · {c.supplier_name}
              <br />
              Envio: {formatDateTimeBR(c.cancellation_sent_at)}
            </div>
            {time(c)}
            <div className="mt-3">{actions(c)}</div>
          </div>
        ))}
      </div>
      <div className="flex justify-between">
        <Button
          size="sm"
          variant="outline"
          disabled={!f.page}
          onClick={() => patch({ page: f.page - 1 })}
        >
          Anterior
        </Button>
        <span className="text-sm">
          Página {f.page + 1} de {Math.max(1, Math.ceil(q.data.total / 25))}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={(f.page + 1) * 25 >= q.data.total}
          onClick={() => patch({ page: f.page + 1 })}
        >
          Próxima
        </Button>
      </div>
      {selected && (
        <ConferenceDialog chip={selected} onClose={() => setSelected(null)} onSaved={refresh} />
      )}
      {history && <ConferenceHistory chip={history} onClose={() => setHistory(null)} />}
      {attempts && (
        <Dialog open onOpenChange={(o) => !o && setAttempts(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Tentativas de cancelamento</DialogTitle>
              <DialogDescription>
                ICCID {attempts.iccid}. Cada reenvio reinicia o prazo de 72 horas úteis.
              </DialogDescription>
            </DialogHeader>
            <CancellationAttemptsPanel
              chipId={attempts.id}
              revision={attempts.revision}
              onChanged={refresh}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
