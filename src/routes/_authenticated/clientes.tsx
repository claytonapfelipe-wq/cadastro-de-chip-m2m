import { AirTags } from "@/components/app/AirTags";
import {ReviewCustomerLines} from "@/components/app/ReviewCustomerLines";
import { QualityReview } from "@/components/app/QualityReview";
import { CustomerIssues } from "@/components/app/CustomerIssues";
import type { ReviewField } from "@/lib/quality";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { ExportDialog } from "@/components/app/ExportDialog";
import { createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Plus, History, Pencil, Power } from "lucide-react";
import { customersFn, customerActiveFn, clientesResumoFn } from "@/lib/api/customers.functions";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { CabecalhoTela, CartaoNumero } from "@/components/app/CabecalhoTela";
import { customerFilter, type Customer } from "@/lib/customer-rules";
import { CustomerForm, CustomerDetails } from "@/components/app/CustomerDialogs";
import { Button } from "@/components/ui/button";
import { ListSearch } from "@/components/app/ListSearch";
import { Badge } from "@/components/ui/badge";
import { plural } from "@/lib/utils";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/app/Loading";
const query = (f: ReturnType<typeof customerFilter.parse>) =>
  queryOptions({ queryKey: ["customers", f], refetchInterval: 60_000, queryFn: () => customersFn({ data: f }) });
export const Route = createFileRoute("/_authenticated/clientes")({
  validateSearch: (s: Record<string, unknown> & SearchSchemaInput) => {
    const r = customerFilter.safeParse({ ...s, page: Number(s["page"] ?? 0) });
    return r.success ? r.data : customerFilter.parse({});
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(query(deps)),
  pendingComponent: () => <Spinner label="Carregando clientes…" />,
  head: () => ({
    meta: [
      { title: "Clientes | CarBlock Chips M2M" },
      { name: "description", content: "Clientes, veículos, linhas e histórico de vínculos." },
      { property: "og:title", content: "Clientes | CarBlock Chips M2M" },
      { property: "og:description", content: "Cadastro e vínculos de clientes CarBlock." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CustomersPage,
});
function CustomersPage() {
  const admin = Route.useRouteContext().me.role === "administrador";
  const f = Route.useSearch(),
    navigate = Route.useNavigate(),
    qc = useQueryClient(),
    q = useSuspenseQuery(query(f)),
    act = useServerFn(customerActiveFn);
  const resumoFn = useServerFn(clientesResumoFn);
  const resumo = useQuery({
    queryKey: ["clientes-resumo"],
    queryFn: () => resumoFn(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const [form, setForm] = useState<{ initial: Customer | null; focus?: ReviewField } | null>(null),
    [details, setDetails] = useState<Customer | null>(null),
    [confirm, setConfirm] = useState<Customer | null>(null);
  const refresh = () => atualizarIndicadoresDeChips(qc);
  const m = useMutation({
    mutationFn: (c: Customer & {reviewed?:Record<string,number>}) =>
      act({ data: { id: c.id, revision: c.revision, active: !c.active, ...(c.reviewed?{reviewed:c.reviewed}:{}) } }),
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
  });
  const patch = (p: Partial<typeof f>) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...p, page: p.page ?? 0 }), replace: true });
  const issues = (c: Customer) => admin && (
    <CustomerIssues customer={c} edit={(focus) => setForm({initial:c, focus})} />
  );
  const actions = (c: Customer) => (
    <div className="flex gap-1">
      <Button
        size="icon"
        variant="ghost"
        title="Editar cliente"
        onClick={() => setForm({ initial: c })}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Vínculos e histórico"
        onClick={() => setDetails(c)}
      >
        <History className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="outline"
        title={c.active ? "Inativar" : "Reativar"}
        onClick={() => {
          m.reset();
          setConfirm(c);
        }}
      >
        <Power className="h-4 w-4" />
      </Button>
    </div>
  );
  return (
    <div className="space-y-5">
      <CabecalhoTela
        rotulo="Cadastros"
        titulo="Clientes"
        descricao="Totais de todos os clientes. Cada IMEI distinto identifica um rastreador. As AirTags são contadas separadamente."
        acoes={
          <>
            {admin && <QualityReview customerEntry />}
            <ExportDialog module="clientes" filter={f} />
            <Button onClick={() => setForm({ initial: null })}>
              <Plus className="mr-2 h-4 w-4" />
              Novo cliente
            </Button>
          </>
        }
      />
      {resumo.isError ? (
        <div role="alert" className="flex items-center gap-3">
          Não foi possível consultar os totais.
          <Button variant="outline" size="sm" onClick={() => resumo.refetch()}>Tentar novamente</Button>
        </div>
      ) : (
        <section aria-label="Resumo de clientes e equipamentos" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <CartaoNumero rotulo="Clientes" valor={resumo.data?.total} nota="cadastrados" carregando={resumo.isLoading} />
          <CartaoNumero rotulo="Chips" valor={resumo.data?.chips} nota={resumo.data ? "em " + plural(resumo.data.com_chip,"cliente") : ""} destaque="bom" carregando={resumo.isLoading} />
          <CartaoNumero rotulo="Rastreadores" valor={resumo.data?.rastreadores} nota={resumo.data ? "em " + plural(resumo.data.com_rastreador,"cliente") : ""} destaque="bom" carregando={resumo.isLoading} />
          <CartaoNumero rotulo="AirTags" valor={resumo.data?.airtags} nota={resumo.data ? "em " + plural(resumo.data.com_airtag,"cliente") : ""} destaque="bom" carregando={resumo.isLoading} />
          <CartaoNumero rotulo="Sem linha" valor={resumo.data?.sem_chip} nota="clientes sem chip" destaque="atencao" carregando={resumo.isLoading} />
          <CartaoNumero rotulo="Novos este mês" valor={resumo.data?.novos_mes} nota="clientes desde o dia 1" carregando={resumo.isLoading} />
        </section>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <ListSearch
          aria-label="Buscar clientes"
          placeholder="Nome, CPF/CNPJ, e-mail ou telefone"
          maxLength={100}
          value={f.q}
          onSearch={(q) => patch({ q })}
        />
        <Select value={f.status} onValueChange={(v) => patch({ status: v as typeof f.status })}>
          <SelectTrigger aria-label="Situação">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="ativos">Ativos</SelectItem>
            <SelectItem value="inativos">Inativos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={f.sort} onValueChange={(v) => patch({ sort: v as typeof f.sort })}>
          <SelectTrigger aria-label="Ordenação">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nome">Nome crescente</SelectItem>
            <SelectItem value="nome_desc">Nome decrescente</SelectItem>
            <SelectItem value="atualizado">Atualização recente</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="text-sm text-muted-foreground">{plural(q.data.total, "cliente")}</p>
      {!q.data.rows.length && (
        <p className="border-y py-12 text-center text-muted-foreground">
          Nenhum cliente encontrado. Use Novo cliente para cadastrar ou ajuste os filtros.
        </p>
      )}
      <div className="hidden overflow-auto rounded-lg border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {["Cliente", "CPF/CNPJ", "Contato", "Chips", "Rastreadores", "AirTags", "Situação", "Ações"].map((l) => (
                <TableHead key={l}>{l}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="max-w-48 break-words font-semibold">{c.name}{issues(c)}</TableCell>
                <TableCell className="font-mono text-xs">{c.document}</TableCell>
                <TableCell>
                  <div>{c.phone}</div>
                  <div className="text-xs">{c.email}</div>
                </TableCell>
                <TableCell className="tabular-nums">{c.chip_count}</TableCell>
                <TableCell className="tabular-nums">{c.tracker_count ?? "—"}</TableCell>
                <TableCell className="tabular-nums">{c.tag_count ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={c.active ? "success" : "outline"}>
                    {c.active ? "Ativo" : "Inativo"}
                  </Badge>
                </TableCell>
                <TableCell>{actions(c)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-3 md:hidden">
        {q.data.rows.map((c) => (
          <div key={c.id} className="rounded-lg border bg-card p-4">
            <div className="break-words font-semibold">{c.name}</div>
            {issues(c)}
            <div className="break-all text-sm text-muted-foreground">
              {c.document} · {c.email}
              <br />
              {c.phone} ·{" "}
              {c.active ? "Ativo" : "Inativo"}
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-muted py-2 text-center text-xs">
              <div><dt>Chips</dt><dd className="text-base font-semibold">{c.chip_count}</dd></div>
              <div><dt>Rastreadores</dt><dd className="text-base font-semibold">{c.tracker_count ?? "—"}</dd></div>
              <div><dt>AirTags</dt><dd className="text-base font-semibold">{c.tag_count ?? "—"}</dd></div>
            </dl>
            <div className="mt-2">{actions(c)}</div>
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
      {form && (
        <CustomerForm allowLink focusField={form.focus} initial={form.initial} onClose={() => setForm(null)} onSaved={refresh} />
      )}
      {details && (
        <CustomerDetails customer={details} onClose={() => setDetails(null)} onSaved={refresh} />
      )}
      <Dialog
        open={!!confirm}
        onOpenChange={(o) => {
          if (!o) setConfirm(null);
        }}
      >
        <DialogContent className="grid-cols-1 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{confirm?.active ? "Inativar cliente" : "Reativar cliente"}</DialogTitle>
            <DialogDescription>
              {confirm?.name}. O histórico será preservado.
            </DialogDescription>
          </DialogHeader>
          {m.error && (
            <Alert variant="destructive">
              <AlertDescription>{m.error.message}</AlertDescription>
            </Alert>
          )}
          {confirm?.active && <AirTags client={confirm} review />}
          {confirm?.active && <ReviewCustomerLines key={confirm.id} customer={confirm} disabled={m.isPending} refresh={refresh} confirm={reviewed=>m.mutate({...confirm,reviewed})}/>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Voltar
            </Button>
            {!confirm?.active && <Button
              disabled={m.isPending}
              onClick={() => {
                if (confirm) m.mutate(confirm);
              }}
            >
              Confirmar
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
