import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  saveCustomerFn,
  customersFn,
  customerDetailsFn,
  assignChipFn,
} from "@/lib/api/customers.functions";
import { customerSchema, assignmentSchema, HOLDER_BLOCKED_MESSAGE, type Customer } from "@/lib/customer-rules";
import { formatLocalDate, CHIP_LABELS, ACTION_LABELS, allowedActions, type ChipAction, type ChipRow } from "@/lib/chip-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { ChipActionDialog } from "./ChipDialogs";
import { CustomerLines } from "./CustomerLines";
import { OperationalTimeline } from "./OperationalTimeline";
export function CustomerForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: Customer | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveCustomerFn);
  const [manageLines,setManageLines] = useState(false);
  const [f, setF] = useState({
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    name: initial?.name ?? "",
    document: initial?.document ?? "",
    email: initial?.email ?? "",
    phone: initial?.phone ?? "",
  });
  const [error, setError] = useState("");
  const m = useMutation({
    mutationFn: () => save({ data: f }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e.message),
  });
  return (
    <>
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Editar cliente" : "Novo cliente"}</DialogTitle>
          <DialogDescription>Dados do cliente</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const v = customerSchema.safeParse(f);
            if (!v.success) {
              setError(v.error.issues[0]?.message ?? "Dados inválidos");
              return;
            }
            setError("");
            m.mutate();
          }}
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {(
            [
              ["name", "Nome / razão social"],
              ["document", "CPF / CNPJ"],
              ["email", "E-mail"],
              ["phone", "Telefone"],
            ] as const
          ).map(([k, l]) => (
            <div key={k} className="space-y-1">
              <Label htmlFor={"customer-" + k}>{l} *</Label>
              <Input
                id={"customer-" + k}
                required
                type={k === "email" ? "email" : "text"}
                value={f[k]}
                maxLength={k === "name" ? 160 : k === "email" ? 254 : 30}
                onChange={(e) => setF({ ...f, [k]: e.target.value })}
              />
            </div>
          ))}
          {initial && <><Button type="button" variant="outline" onClick={()=>setManageLines(true)}>Vincular / desvincular / transferir linhas</Button><CustomerLines customer={initial} onSaved={onSaved}/></>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Voltar
            </Button>
            <Button disabled={m.isPending}>Salvar cliente</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {initial && manageLines && <CustomerDetails customer={initial} onClose={()=>setManageLines(false)} onSaved={onSaved}/>}
    </>
  );
}
type AssignmentChip = {
  status: string;
  id: string;
  revision: number;
  client_id: string | null;
  msisdn: string | null;
  iccid: string;
  vehicle_model: string | null;
  vehicle_plate: string | null;
};
export function AssignmentDialog({
  chip,
  target,
  onClose,
  onSaved,
}: {
  chip: AssignmentChip;
  target: Customer;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(assignChipFn);
  const list = useServerFn(customersFn);
  const [q, setQ] = useState("");
  const [id, setId] = useState(target.id);
  const [model, setModel] = useState(
    chip.client_id === target.id ? (chip.vehicle_model ?? "") : "",
  );
  const [plate, setPlate] = useState(
    chip.client_id === target.id ? (chip.vehicle_plate ?? "") : "",
  );
  const [error, setError] = useState("");
  const options = useQuery({
    queryKey: ["customer-options", q],
    queryFn: () => list({ data: { q, status: "ativos" } }),
  });
  const m = useMutation({
    mutationFn: () =>
      act({
        data: {
          chip: chip.id,
          revision: chip.revision,
          expected: chip.client_id,
          customer: id === "none" ? null : id,
          model,
          plate,
          confirm: true,
        },
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirmar vínculo / transferência</DialogTitle>
          <DialogDescription>
            ICCID {chip.iccid} · Para transferir ou desvincular, use Linhas vinculadas no modal Editar cliente.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar cliente de destino"
          aria-label="Buscar cliente de destino"
        />
        <Select value={id} onValueChange={setId} disabled>
          <SelectTrigger aria-label="Cliente de destino">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Desvincular (sem cliente)</SelectItem>
            <SelectItem value={target.id}>{target.name}</SelectItem>
            {options.data?.rows
              .filter((c) => c.id !== target.id)
              .map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} · {c.document}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {id !== "none" && (
          <>
            <Label htmlFor="vehicle-model">Modelo do veículo</Label>
            <Input
              id="vehicle-model"
              value={model}
              maxLength={120}
              onChange={(e) => setModel(e.target.value)}
            />
            <Label htmlFor="vehicle-plate">Placa</Label>
            <Input
              id="vehicle-plate"
              value={plate}
              maxLength={9}
              onChange={(e) => setPlate(e.target.value)}
            />
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button
            disabled={m.isPending || ((id === "none" ? null : id) !== chip.client_id)}
            onClick={() => {
              if ((id === "none" ? null : id) !== chip.client_id) { setError(HOLDER_BLOCKED_MESSAGE); return; }
              const r = assignmentSchema.safeParse({
                chip: chip.id,
                revision: chip.revision,
                expected: chip.client_id,
                customer: id === "none" ? null : id,
                model,
                plate,
                confirm: true,
              });
              if (!r.success) {
                setError(r.error.issues[0]?.message ?? "Dados inválidos");
                return;
              }
              m.mutate();
            }}
          >
            Confirmar alteração
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function CustomerDetails({
  customer,
  onClose,
  onSaved,
}: {
  customer: Customer;
  onClose: () => void;
  onSaved: () => void;
}) {
  const get = useServerFn(customerDetailsFn);
  const [page, setPage] = useState(0),
    [selected, setSelected] = useState<AssignmentChip | null>(null),
    [operation,setOperation]=useState<{chip:ChipRow;action:ChipAction}|null>(null);
  const d = useQuery({
    queryKey: ["customer-details", customer.id, page],
    queryFn: () => get({ data: { id: customer.id, page } }),
  });
  return (
    <>
      <Dialog
        open
        onOpenChange={(o) => {
          if (!o) onClose();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{customer.name}</DialogTitle>
            <DialogDescription>
              {customer.document} · {customer.active ? "Ativo" : "Inativo"}
            </DialogDescription>
          </DialogHeader>
          {d.error && (
            <Alert variant="destructive">
              <AlertDescription>{d.error.message}</AlertDescription>
            </Alert>
          )}
          <h2 className="font-semibold">Veículos e linhas vinculadas</h2>
          {d.isPending && <p>Carregando…</p>}
          {d.data?.chips.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhuma linha vinculada.</p>
          )}
          {d.data?.chips.map((c) => (
            <div key={c.id} className="space-y-1 border-b py-3 text-sm">
              <div className="break-all font-semibold">
                {c.msisdn ?? "Sem linha"} · ICCID {c.iccid}
              </div>
              <div>
                {c.vehicle_model ?? "Sem veículo"} · {c.vehicle_plate ?? "Sem placa"} ·{" "}
                {CHIP_LABELS[c.status]}
              </div>
              <div>
                IMEI: {c.imei ?? "—"} · Compra: {formatLocalDate(c.purchase_date)} · Ativação:{" "}
                {formatLocalDate(c.activation_date)}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelected(c)}>Editar veículo</Button>
                {allowedActions(c.status).map(action=><Button key={action} variant="outline" size="sm" onClick={()=>setOperation({chip:{...c,activation_deadline:c.activation_deadline??"",carrier_name:"",supplier_name:""},action})}>{ACTION_LABELS[action]}</Button>)}
              </div>
            </div>
          ))}
          <CustomerLines customer={customer} onSaved={()=>{d.refetch();onSaved();}}/>
          <h2 className="font-semibold">Histórico do cliente</h2>
          <OperationalTimeline entries={d.data?.history ?? []} />
          <div className="flex justify-between">
            <Button
              variant="outline"
              size="sm"
              disabled={!page}
              onClick={() => setPage((p) => p - 1)}
            >
              Anterior
            </Button>
            <span className="text-sm">Histórico / vínculos · {page + 1}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={
                !d.data || (page + 1) * 25 >= Math.max(d.data.totalHistory, customer.chip_count)
              }
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {operation && <ChipActionDialog chip={operation.chip} action={operation.action} onClose={()=>setOperation(null)} onSaved={()=>{d.refetch();onSaved();}}/>}
      {selected && (
        <AssignmentDialog
          chip={selected}
          target={customer}
          onClose={() => setSelected(null)}
          onSaved={()=>{d.refetch();onSaved();}}
        />
      )}
    </>
  );
}
