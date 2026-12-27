import { saveFeedback } from "@/lib/save-feedback";
import { ExportDialog } from "@/components/app/ExportDialog";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Power, PowerOff, Search, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  chipsPorFornecedorFn,
  listSuppliersFn,
  saveSupplierFn,
  saveSupplierStockAlertFn,
  setSupplierActiveFn,
} from "@/lib/api/suppliers.functions";
import { CarrierPicker } from "@/components/app/CarrierPicker";
import { ContadorFornecedor, DetalheChipsFornecedor } from "@/components/app/ContadorFornecedor";
import { CabecalhoTela, CartaoNumero } from "@/components/app/CabecalhoTela";
import { StockAlertField } from "@/components/app/StockAlertField";
import { setSupplierCancellationEmailFn } from "@/lib/api/suppliers.functions";
import { can } from "@/lib/user-rules";
import { filterSuppliers, type SupplierFilter } from "@/lib/supplier-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const STATUS = ["todos", "ativos", "inativos"] as const;
const SORTS = ["nome", "nome_desc", "atualizado"] as const;

export const Route = createFileRoute("/_authenticated/fornecedores")({
  validateSearch: (s: Record<string, unknown>): SupplierFilter => ({
    q: typeof s["q"] === "string" ? s["q"] : undefined,
    status: STATUS.includes(s["status"] as never)
      ? (s["status"] as SupplierFilter["status"])
      : undefined,
    carrier: typeof s["carrier"] === "string" ? s["carrier"] : undefined,
    sort: SORTS.includes(s["sort"] as never) ? (s["sort"] as SupplierFilter["sort"]) : undefined,
  }),
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "fornecedores.editar")) throw redirect({ to: "/painel" });
  },
  head: () => ({
    meta: [
      { title: "Fornecedores | CarBlock Chips M2M" },
      { name: "description", content: "Cadastro de fornecedores de chips e operadoras/MVNOs." },
      { property: "og:title", content: "Fornecedores | CarBlock Chips M2M" },
      { property: "og:description", content: "Cadastro de fornecedores de chips e operadoras." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FornecedoresPage,
});

type Data = Awaited<ReturnType<typeof listSuppliersFn>>;
type Supplier = Data["suppliers"][number];
type FormState = {
  id: string | null;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string;
  notes: string;
  carrier_ids: string[];
  stock_alert_enabled: boolean;
  min_stock: number;
  cancellation_email: string;
};
const EMPTY: FormState = {
  id: null,
  company_name: "",
  contact_name: "",
  phone: "",
  email: "",
  notes: "",
  carrier_ids: [],
  stock_alert_enabled: false,
  min_stock: 0,
  cancellation_email: "",
};

function FornecedoresPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const list = useServerFn(listSuppliersFn);
  const save = useServerFn(saveSupplierFn);
  const toggle = useServerFn(setSupplierActiveFn);
  const salvarAlerta = useServerFn(saveSupplierStockAlertFn);
  const salvarEmailCancelamento = useServerFn(setSupplierCancellationEmailFn);
  const q = useQuery({ queryKey: ["fornecedores"], queryFn: () => list() });
  // Contadores de chips: vêm de uma consulta à parte para a lista de
  // fornecedores abrir na hora, sem esperar a contagem dos chips.
  const contar = useServerFn(chipsPorFornecedorFn);
  const contagens = useQuery({
    queryKey: ["fornecedores-chips"],
    queryFn: () => contar(),
    staleTime: 30_000,
  });
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Supplier | null>(null);

  const setSearch = (patch: Partial<SupplierFilter>) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  const carriers = q.data?.carriers ?? [];
  const carrierName = useMemo(() => new Map(carriers.map((c) => [c.id, c.name])), [carriers]);
  const rows = useMemo(() => filterSuppliers(q.data?.suppliers ?? [], search), [q.data, search]);
  const contagemDe = useMemo(
    () => new Map((contagens.data ?? []).map((c) => [c.supplier_id, c])),
    [contagens.data],
  );
  const all = q.data?.suppliers ?? [];
  const stats = {
    total: all.length,
    ativos: all.filter((s) => s.active).length,
    inativos: all.filter((s) => !s.active).length,
    operadoras: carriers.filter((c) => c.active).length,
  };

  const saveM = useMutation({
    mutationFn: async (f: FormState) => {
      const { stock_alert_enabled, min_stock, cancellation_email, ...dados } = f;
      // O cadastro é o que importa: nada depois dele pode impedir o salvamento.
      // Estoque mínimo e e-mail de cancelamento são opcionais e são gravados
      // em RPC à parte; se falharem, o fornecedor continua salvo.
      const r = await save({ data: dados });
      const avisos: string[] = [];
      try {
        await salvarAlerta({
          data: { id: r.id, enabled: stock_alert_enabled, min_stock },
        });
      } catch {
        avisos.push("estoque mínimo");
      }
      try {
        await salvarEmailCancelamento({
          data: { id: r.id, email: cancellation_email.trim() || null },
        });
      } catch {
        avisos.push("e-mail de cancelamento");
      }
      return { ...r, avisos };
    },
    onSuccess: (d, f) => {
      const avisos = (d as { avisos?: string[] }).avisos ?? [];
      if (avisos.length)
        saveFeedback.warning(
          `${f.id ? "Fornecedor atualizado" : "Fornecedor cadastrado"}, mas não foi possível gravar: ${avisos.join(" e ")}. Tente de novo mais tarde.`,
        );
      else saveFeedback.success(f.id ? "Fornecedor atualizado." : "Fornecedor cadastrado.");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["fornecedores"] });
      qc.invalidateQueries({ queryKey: ["chip-options"] });
      qc.invalidateQueries({ queryKey: ["chips"] });
      qc.invalidateQueries({ queryKey: ["stock-board"] });
      qc.invalidateQueries({ queryKey: ["available-stock"] });
      qc.invalidateQueries({ queryKey: ["financial-lines"] });
    },
    onError: (e) => {
      saveFeedback.error(e);
      setFormError(e instanceof Error ? e.message : "Erro ao salvar.");
    },
  });
  const statusM = useMutation({
    mutationFn: (s: Supplier) => toggle({ data: { id: s.id, active: !s.active } }),
    onSuccess: (r) => {
      toast.success(r.active ? "Fornecedor reativado." : "Fornecedor inativado.");
      qc.invalidateQueries({ queryKey: ["fornecedores"] });
      qc.invalidateQueries({ queryKey: ["chip-options"] });
      qc.invalidateQueries({ queryKey: ["chips"] });
      qc.invalidateQueries({ queryKey: ["stock-board"] });
      qc.invalidateQueries({ queryKey: ["available-stock"] });
      qc.invalidateQueries({ queryKey: ["financial-lines"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro."),
    onSettled: () => setConfirm(null),
  });

  function open(f: FormState) {
    setFormError(null);
    setForm(f);
  }
  const edit = (s: Supplier) =>
    open({
      id: s.id,
      company_name: s.company_name,
      contact_name: s.contact_name ?? "",
      phone: s.phone ?? "",
      email: s.email ?? "",
      notes: s.notes ?? "",
      carrier_ids: s.carrier_ids,
      stock_alert_enabled: s.stock_alert_enabled ?? false,
      cancellation_email: (s as { cancellation_email?: string | null }).cancellation_email ?? "",
      min_stock: s.min_stock ?? 0,
    });
  const chips = (s: Supplier) =>
    s.carrier_ids.length ? (
      <div className="flex flex-wrap gap-1">
        {s.carrier_ids
          .map((id) => carrierName.get(id) ?? "?")
          .sort((a, b) => a.localeCompare(b, "pt-BR"))
          .map((n) => (
            <Badge key={n} variant="secondary" className="font-normal">
              {n}
            </Badge>
          ))}
      </div>
    ) : (
      <span className="text-sm text-muted-foreground">Nenhuma</span>
    );
  const actions = (s: Supplier) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="icon"
        title="Editar fornecedor"
        aria-label="Editar fornecedor"
        onClick={() => edit(s)}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        title={s.active ? "Inativar fornecedor" : "Reativar fornecedor"}
        aria-label={s.active ? "Inativar fornecedor" : "Reativar fornecedor"}
        onClick={() => setConfirm(s)}
      >
        {s.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <CabecalhoTela
        rotulo="Cadastros"
        titulo="Fornecedores"
        descricao="Quem vende as linhas para a CarBlock, com contato e a contagem de chips de cada um. O estoque mínimo avisa quando a linha está acabando."
        acoes={
          <>
            <ExportDialog module="fornecedores" filter={search} />
            <Button onClick={() => open(EMPTY)} className="shrink-0">
              <Plus className="mr-1.5 h-4 w-4" /> Novo fornecedor
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CartaoNumero rotulo="Fornecedores" valor={stats.total} carregando={q.isLoading} />
        <CartaoNumero rotulo="Ativos" valor={stats.ativos} destaque="bom" carregando={q.isLoading} />
        <CartaoNumero rotulo="Inativos" valor={stats.inativos} carregando={q.isLoading} />
        <CartaoNumero rotulo="Operadoras ativas" valor={stats.operadoras} carregando={q.isLoading} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_200px_190px]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Buscar fornecedor"
            placeholder="Buscar por empresa, atendente, e-mail ou telefone"
            className="pl-9"
            value={search.q ?? ""}
            onChange={(e) => setSearch({ q: e.target.value || undefined })}
          />
        </div>
        <Select
          value={search.status ?? "todos"}
          onValueChange={(v) => setSearch({ status: v === "todos" ? undefined : (v as never) })}
        >
          <SelectTrigger aria-label="Filtrar por status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os status</SelectItem>
            <SelectItem value="ativos">Ativos</SelectItem>
            <SelectItem value="inativos">Inativos</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={search.carrier ?? "todas"}
          onValueChange={(v) => setSearch({ carrier: v === "todas" ? undefined : v })}
        >
          <SelectTrigger aria-label="Filtrar por operadora">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as operadoras</SelectItem>
            {carriers.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
                {!c.active ? " (inativa)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={search.sort ?? "nome"}
          onValueChange={(v) => setSearch({ sort: v === "nome" ? undefined : (v as never) })}
        >
          <SelectTrigger aria-label="Ordenar">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nome">Nome (A–Z)</SelectItem>
            <SelectItem value="nome_desc">Nome (Z–A)</SelectItem>
            <SelectItem value="atualizado">Atualizados recentemente</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {q.isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando fornecedores…
        </div>
      )}
      {q.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {q.error.message}{" "}
            <button className="underline" onClick={() => q.refetch()}>
              Tentar novamente
            </button>
          </AlertDescription>
        </Alert>
      )}
      {q.data && all.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <Truck className="h-8 w-8 text-muted-foreground" />
            <div className="font-semibold">Nenhum fornecedor cadastrado</div>
            <p className="text-sm text-muted-foreground">
              Cadastre o primeiro fornecedor e vincule as operadoras que ele atende.
            </p>
            <Button onClick={() => open(EMPTY)}>
              <Plus className="mr-1.5 h-4 w-4" /> Novo fornecedor
            </Button>
          </CardContent>
        </Card>
      )}
      {q.data && all.length > 0 && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nenhum fornecedor encontrado com esses filtros.
        </p>
      )}

      {rows.length > 0 && (
        <>
          <Card className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Contato</TableHead>
                  <TableHead>Chips</TableHead>
                  <TableHead>Operadoras</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id} className={s.active ? "" : "opacity-70"}>
                    <TableCell>
                      <div className="font-medium">{s.company_name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        <span>Atualizado em {formatDateTimeBR(s.updated_at)}</span>
                        {s.stock_alert_enabled && (
                          <Badge variant="outline" className="font-normal">
                            Aviso ≤ {s.min_stock}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      <div>{s.contact_name ?? "—"}</div>
                      <div className="text-muted-foreground">
                        {[s.phone, s.email].filter(Boolean).join(" · ") || ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <ContadorFornecedor
                        contagem={contagemDe.get(s.id)}
                        carregando={contagens.isLoading}
                      />
                    </TableCell>
                    <TableCell className="max-w-xs">{chips(s)}</TableCell>
                    <TableCell>
                      <Badge variant={s.active ? "default" : "destructive"}>
                        {s.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">{actions(s)}</div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="grid gap-3 md:hidden">
            {rows.map((s) => (
              <Card key={s.id} className={s.active ? "" : "opacity-70"}>
                <CardContent className="space-y-3 p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{s.company_name}</div>
                      <div className="truncate text-sm text-muted-foreground">
                        {[s.contact_name, s.phone, s.email].filter(Boolean).join(" · ") ||
                          "Sem contato"}
                      </div>
                      {s.stock_alert_enabled && (
                        <div className="text-xs text-muted-foreground">
                          Aviso de estoque ≤ {s.min_stock}
                        </div>
                      )}
                    </div>
                    <Badge variant={s.active ? "default" : "destructive"} className="shrink-0">
                      {s.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </div>
                  <ContadorFornecedor
                    contagem={contagemDe.get(s.id)}
                    carregando={contagens.isLoading}
                  />
                  {chips(s)}
                  {actions(s)}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar fornecedor" : "Novo fornecedor"}</DialogTitle>
          </DialogHeader>
          {form && form.id && (
            <DetalheChipsFornecedor supplierId={form.id} />
          )}
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setFormError(null);
                if (!form.company_name.trim()) { saveFeedback.warning("Informe o nome da empresa antes de salvar."); return setFormError("Informe o nome da empresa."); }
                saveM.mutate(form);
              }}
            >
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                <Label htmlFor="s-company">Nome da empresa *</Label>
                <Input
                  id="s-company"
                  maxLength={120}
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="s-contact">Nome do atendente</Label>
                  <Input
                    id="s-contact"
                    maxLength={120}
                    value={form.contact_name}
                    onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="s-phone">Telefone</Label>
                  <Input
                    id="s-phone"
                    type="tel"
                    maxLength={25}
                    placeholder="(11) 99999-9999"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="s-email">E-mail</Label>
                  <Input
                    id="s-email"
                    type="email"
                    maxLength={254}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
              </div>
              <CarrierPicker
                carriers={carriers}
                selected={form.carrier_ids}
                onChange={(ids) => setForm({ ...form, carrier_ids: ids })}
                onError={setFormError}
              />
              <StockAlertField
                supplierId={form.id ?? null}
                value={{
                  enabled: form.stock_alert_enabled,
                  min_stock: form.min_stock,
                }}
                onChange={(v) =>
                  setForm({ ...form, stock_alert_enabled: v.enabled, min_stock: v.min_stock })
                }
              />
              <div className="space-y-2">
                <Label htmlFor="s-cancel-email">E-mail do setor de cancelamento</Label>
                <Input
                  id="s-cancel-email"
                  type="email"
                  maxLength={254}
                  placeholder="cancelamento@fornecedor.com.br"
                  value={form.cancellation_email}
                  onChange={(e) => setForm({ ...form, cancellation_email: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Quando alguém pedir o cancelamento de linhas deste fornecedor, o sistema se
                  oferece para enviar o pedido por e-mail para este endereço.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="s-notes">Observações</Label>
                <Textarea
                  id="s-notes"
                  maxLength={2000}
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={saveM.isPending}>
                  {saveM.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  Salvar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.active ? "Inativar fornecedor?" : "Reativar fornecedor?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.active
                ? `"${confirm?.company_name}" ficará marcado como inativo. Nenhum dado é apagado e é possível reativar depois.`
                : `"${confirm?.company_name}" voltará a ficar ativo.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={statusM.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (confirm) statusM.mutate(confirm);
              }}
            >
              {confirm?.active ? "Inativar" : "Reativar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}