import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { customersFn, assignChipFn } from "@/lib/api/customers.functions";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { chipOptionsFn, saveChipFn, chipActionFn, chipHistoryFn } from "@/lib/api/chips.functions";
import {
  ACTION_LABELS,
  CHIP_LABELS,
  activationDeadline,
  formatLocalDate,
  todayBR,
  allowedActions,
  type ChipAction,
  type ChipRow,
} from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
type Options = Awaited<ReturnType<typeof chipOptionsFn>>;

export function ChipFormDialog({
  initial,
  options,
  onClose,
  onSaved,
}: {
  initial: ChipRow | null;
  options: Options;
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveChipFn);
  const listCustomers = useServerFn(customersFn);
  const assign = useServerFn(assignChipFn);
  const [customerSearch,setCustomerSearch] = useState("");
  const [customer,setCustomer] = useState(initial?.client_id ?? "none");
  const [operation,setOperation]=useState<ChipAction|null>(null);
  const customers = useQuery({queryKey:["customer-options",customerSearch],queryFn:()=>listCustomers({data:{q:customerSearch,status:"ativos"}}),enabled:!!initial});
  const link = useMutation({mutationFn:(destination:string)=>{if(!initial)throw new Error("Salve o chip primeiro.");if(destination!=="none"&&initial.status==="cancelado")throw new Error("A vinculação de chips cancelados depende da atualização do banco.");if(destination==="none"&&(initial.vehicle_model||initial.vehicle_plate))throw new Error("Esta linha contém dados de veículo. A desvinculação precisa da atualização do banco para preservá-los.");return assign({data:{chip:initial.id,revision:initial.revision,expected:initial.client_id??null,customer:destination==="none"?null:destination,model:initial.vehicle_model??"",plate:initial.vehicle_plate??"",confirm:true}});},onSuccess:()=>{toast.success("Vínculo atualizado.");onSaved();onClose();},onError:e=>setError(e.message)});
  const [f, setF] = useState({
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    msisdn: initial?.msisdn ?? "",
    iccid: initial?.iccid ?? "",
    imei: initial?.imei ?? "",
    supplier_id: initial?.supplier_id ?? "",
    carrier_id: initial?.carrier_id ?? "",
    purchase_date: initial?.purchase_date ?? "",
    notes: initial?.notes ?? "",
  });
  const [error, setError] = useState("");
  const [duplicateIds, setDuplicateIds] = useState<string[] | null>(null);
  const mutation = useMutation({
    mutationFn: (ids: string[]) => save({ data: { form: f, duplicateIds: ids } }),
    onSuccess: (r) => {
      if (!r.ok) {
        setDuplicateIds(r.duplicateIds);
        return;
      }
      toast.success(initial ? "Chip atualizado." : "Chip cadastrado.");
      onSaved();
      onClose();
    },
    onError: (e) => {
      setDuplicateIds(null);
      setError(e.message);
    },
  });
  const supplier = options.suppliers.find((s) => s.id === f.supplier_id);
  const carriers = options.carriers.filter(
    (c) =>
      (c.active && supplier?.carrier_ids.includes(c.id)) ||
      (c.id === initial?.carrier_id && f.supplier_id === initial.supplier_id),
  );
  function field(
    key: "msisdn" | "iccid" | "imei" | "purchase_date",
    label: string,
    required = false,
  ) {
    return (
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`chip-${key}`}>
          {label}
          {required ? " *" : ""}
        </Label>
        <Input
          id={`chip-${key}`}
          type={key === "purchase_date" ? "date" : "text"}
          inputMode={key === "iccid" ? "numeric" : undefined}
          maxLength={32}
          required={required}
          value={f[key]}
          onChange={(e) => setF({ ...f, [key]: e.target.value })}
          {...(key === "purchase_date" ? { max: todayBR() } : {})}
        />
      </div>
    );
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !mutation.isPending && !link.isPending) onClose();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{initial ? "Editar chip" : "Novo chip M2M"}</DialogTitle>
            <DialogDescription>
              {initial ? `ICCID ${initial.iccid}` : "Cadastro de linha M2M"}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (!link.isPending && !mutation.isPending) mutation.mutate([]);
            }}
            className="space-y-4"
          >
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {field("msisdn", "Linha (MSISDN)")}
              {field("iccid", "ICCID", true)}
              {field("imei", "IMEI")}
              <div className="space-y-1.5">
                <Label>Fornecedor *</Label>
                <Select
                  value={f.supplier_id}
                  onValueChange={(value) => setF({ ...f, supplier_id: value, carrier_id: "" })}
                >
                  <SelectTrigger aria-label="Fornecedor">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.suppliers
                      .filter((s) => s.active || s.id === initial?.supplier_id)
                      .map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.company_name}
                          {!s.active && " (inativo)"}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Operadora *</Label>
                <Select
                  value={f.carrier_id}
                  onValueChange={(value) => setF({ ...f, carrier_id: value })}
                  disabled={!supplier}
                >
                  <SelectTrigger aria-label="Operadora">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {carriers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {!c.active && " (inativa)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {field("purchase_date", "Data da compra", true)}
            </div>
            {!options.suppliers.some((s) => s.active && s.carrier_ids.length) && (
              <Alert>
                <AlertDescription>
                  Nenhum fornecedor ativo com operadora vinculada. Cadastre o fornecedor antes do
                  chip.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Limite de ativação (90 dias corridos)</span>
                <div className="font-semibold">
                  {formatLocalDate(activationDeadline(f.purchase_date) || null)}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Situação</span>
                <div className="font-semibold">
                  {initial ? CHIP_LABELS[initial.status] : "Aguardando ativação"}
                </div>
              </div>
              {initial && (
                <>
                  <div>Ativação: {formatLocalDate(initial.activation_date)}</div>
                  <div>Envio de cancelamento: {formatDateTimeBR(initial.cancellation_sent_at)}</div>
                  <div>
                    Cancelamento efetivado: {formatDateTimeBR(initial.cancellation_effective_at)}
                  </div>
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chip-notes">Observações</Label>
              <Textarea
                id="chip-notes"
                value={f.notes}
                maxLength={2000}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
              />
            </div>
            {initial ? <section className="space-y-2 border-t pt-3">
              <Label>Cliente vinculado (opcional)</Label>
              <Input aria-label="Buscar cliente" placeholder="Nome, CPF/CNPJ ou e-mail" value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)}/>
              <Select value={customer} onValueChange={setCustomer}>
                <SelectTrigger aria-label="Cliente vinculado"><SelectValue placeholder="Selecione o cliente"/></SelectTrigger>
                <SelectContent><SelectItem value="none">Sem vínculo</SelectItem>
                  {initial.client_id && !customers.data?.rows.some(c=>c.id===initial.client_id) && <SelectItem value={initial.client_id}>Cliente atual</SelectItem>}
                  {customers.data?.rows.map(c=><SelectItem key={c.id} value={c.id}>{c.name} · {c.document}</SelectItem>)}
                </SelectContent>
              </Select>
              {customers.error && <p className="text-sm text-destructive">{customers.error.message}</p>}
              {customers.isPending && <p className="text-sm">Carregando clientes…</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={link.isPending||mutation.isPending||initial.status==="cancelado"||customer==="none"||customer===initial.client_id} onClick={()=>{setError("");link.mutate(customer);}}>{initial.client_id?"Transferir linha":"Vincular cliente"}</Button>
                {initial.client_id && <Button type="button" variant="outline" disabled={link.isPending||mutation.isPending} onClick={()=>{setError("");link.mutate("none");}}>Desvincular linha</Button>}
              </div>
              {initial.status === "cancelado" && <p className="text-xs text-muted-foreground">Vinculação de chips cancelados: em breve, após atualização do banco.</p>}
              <h3 className="pt-2 font-semibold">Situação operacional</h3>
              <div className="flex flex-wrap gap-2">{allowedActions(initial.status).map(action=><Button key={action} type="button" variant="outline" disabled={link.isPending||mutation.isPending} onClick={()=>setOperation(action)}>{ACTION_LABELS[action]}</Button>)}</div>
              <p className="text-xs text-muted-foreground">Ações disponíveis na versão atual do banco.</p>
              <p className="text-xs text-muted-foreground">O botão de vínculo grava apenas a associação. Salve outras alterações separadamente antes de vincular.</p>
            </section>:<p className="text-sm text-muted-foreground">Salve o novo chip para vincular um cliente.</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={mutation.isPending || link.isPending}
              >
                Voltar
              </Button>
              <Button type="submit" disabled={mutation.isPending || link.isPending}>
                {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar chip
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {initial && operation && <ChipActionDialog chip={initial} action={operation} onClose={()=>setOperation(null)} onSaved={()=>{onSaved();onClose();}}/>}
      <AlertDialog open={duplicateIds !== null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Linha já cadastrada</AlertDialogTitle>
            <AlertDialogDescription>
              A linha {f.msisdn} já pertence a {duplicateIds?.length} outro(s) chip(s), incluindo
              cancelados. Confirma cadastrar ou salvar esta linha repetida?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setDuplicateIds(null)}
            >
              Voltar
            </Button>
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                if (duplicateIds) mutation.mutate(duplicateIds);
              }}
            >
              Confirmar linha repetida
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ChipActionDialog({
  chip,
  action,
  onClose,
  onSaved,
}: {
  chip: ChipRow;
  action: ChipAction;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(chipActionFn);
  const needsDate = action === "chip_ativado" || action === "chip_reativado";
  const [date, setDate] = useState(todayBR());
  const m = useMutation({
    mutationFn: () =>
      act({
        data: {
          id: chip.id,
          revision: chip.revision,
          action,
          ...(needsDate ? { activation_date: date } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(ACTION_LABELS[action]);
      onSaved();
      onClose();
    },
  });
  const description =
    action === "chip_cancelamento_enviado"
      ? "Confirma que o pedido de cancelamento foi enviado à operadora? O horário atual de Brasília será registrado."
      : action === "chip_nao_cancelado"
        ? "Confirma que o cancelamento ainda não foi efetivado? O chip permanecerá em cancelamento e esta conferência será registrada."
        : action === "chip_cancelado"
          ? "Confirma que o cancelamento foi efetivado externamente? O horário atual será registrado."
          : "Confirma que a ativação foi efetivada externamente? Esta ação não envia comandos à operadora; o histórico anterior será preservado.";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !m.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ACTION_LABELS[action]}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="break-all text-sm">
          Linha: {chip.msisdn ?? "—"} · ICCID: {chip.iccid}
        </div>
        {m.error && (
          <Alert variant="destructive">
            <AlertDescription>{m.error.message}</AlertDescription>
          </Alert>
        )}
        {needsDate && (
          <div className="space-y-2">
            <Label htmlFor="activation-date">Data da ativação efetiva *</Label>
            <Input
              id="activation-date"
              type="date"
              value={date}
              min={chip.purchase_date}
              max={todayBR()}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={m.isPending}>
            Voltar
          </Button>
          <Button onClick={() => m.mutate()} disabled={m.isPending || (needsDate && !date)}>
            {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SNAPSHOT_FIELDS: Record<string, string> = {
  msisdn: "Linha",
  iccid: "ICCID",
  imei: "IMEI",
  supplier_id: "Fornecedor (ID)",
  carrier_id: "Operadora (ID)",
  purchase_date: "Compra",
  activation_date: "Ativação",
  activation_deadline: "Limite de ativação",
  cancellation_sent_at: "Envio de cancelamento",
  cancellation_effective_at: "Cancelamento efetivado",
  status: "Situação",
  notes: "Observações",
  client_id: "Cliente (ID)",
  vehicle_model: "Modelo do veículo",
  vehicle_plate: "Placa",
};
function Snapshot({ value }: { value: unknown }) {
  if (!value || typeof value !== "object") return <span>—</span>;
  const data = value as Record<string, unknown>;
  return (
    <dl className="space-y-1 text-xs">
      {Object.entries(SNAPSHOT_FIELDS).map(([key, label]) => {
        const v = data[key];
        const text =
          typeof v !== "string"
            ? "—"
            : key.endsWith("_at")
              ? formatDateTimeBR(v)
              : key.endsWith("_date") || key === "activation_deadline"
                ? formatLocalDate(v)
                : key === "status" && v in CHIP_LABELS
                  ? CHIP_LABELS[v as keyof typeof CHIP_LABELS]
                  : v;
        return (
          <div className="break-words" key={key}>
            <dt className="inline font-semibold">{label}: </dt>
            <dd className="inline">{text}</dd>
          </div>
        );
      })}
    </dl>
  );
}
export function ChipHistoryDialog({ chip, onClose }: { chip: ChipRow; onClose: () => void }) {
  const get = useServerFn(chipHistoryFn);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["chip-history", chip.id, page],
    queryFn: () => get({ data: { id: chip.id, page } }),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Histórico do chip</DialogTitle>
          <DialogDescription>ICCID {chip.iccid} · Horário de Brasília</DialogDescription>
        </DialogHeader>
        {q.isPending && <Loader2 className="h-5 w-5 animate-spin" />}
        {q.error && (
          <Alert variant="destructive">
            <AlertDescription>{q.error.message}</AlertDescription>
          </Alert>
        )}
        <ol className="ml-2 border-l pl-5">
          {q.data?.entries.map((e) => (
            <li key={e.id} className="relative pb-6">
              <div className="absolute -left-6 top-1.5 h-2 w-2 rounded-full bg-primary" />
              <div className="font-semibold">{ACTION_LABELS[e.action] ?? e.action}</div>
              <div className="text-xs text-muted-foreground">
                {formatDateTimeBR(e.created_at)} · {e.actor_name}
              </div>
              <div className="mt-1 text-sm">
                {e.previous_status ? CHIP_LABELS[e.previous_status] : "Novo"} →{" "}
                {CHIP_LABELS[e.new_status]}
              </div>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-primary">Antes e depois</summary>
                <div className="mt-2 grid gap-4 sm:grid-cols-2">
                  <div>
                    <h3 className="mb-2 font-semibold">Antes</h3>
                    <Snapshot value={e.before_data} />
                  </div>
                  <div>
                    <h3 className="mb-2 font-semibold">Depois</h3>
                    <Snapshot value={e.after_data} />
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ol>
        {q.data?.total === 0 && <p className="text-muted-foreground">Nenhum evento encontrado.</p>}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm">
            Página {page + 1} de {Math.max(1, Math.ceil((q.data?.total ?? 0) / 25))}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!q.data || (page + 1) * 25 >= q.data.total}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
