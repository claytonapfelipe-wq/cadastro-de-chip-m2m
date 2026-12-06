import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  saveCustomerFn,
  customersFn,
  customerDetailsFn,
  assignmentSearchFn,
  assignChipFn,
} from "@/lib/api/customers.functions";
import { customerSchema, assignmentSchema, type Customer } from "@/lib/customer-rules";
import { ChipActionDialog } from "./ChipDialogs";
import { formatLocalDate, CHIP_LABELS, allowedActions, ACTION_LABELS, type ChipAction, type ChipRow } from "@/lib/chip-rules";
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
  const [manageLines,setManageLines]=useState(false);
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
  if(manageLines && initial) return <CustomerDetails customer={initial} onClose={()=>setManageLines(false)} onSaved={onSaved}/>;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) onClose();
      }}
    >
      <DialogContent>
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
          {initial && <section className="space-y-2 border-t pt-3"><h2 className="font-semibold">Linhas vinculadas</h2><p className="text-sm text-muted-foreground">{initial.chip_count} linha(s) · Gerencie vínculos com chips cadastrados.</p><Button type="button" variant="outline" onClick={()=>setManageLines(true)}>Vincular / desvincular / transferir linhas</Button></section>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Voltar
            </Button>
            <Button disabled={m.isPending}>Salvar cliente</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
type AssignmentChip = {
  status: ChipRow["status"];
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
  initialDestination,
  onClose,
  onSaved,
}: {
  chip: AssignmentChip;
  target: Customer;
  initialDestination?: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(assignChipFn);
  const list = useServerFn(customersFn);
  const [q, setQ] = useState("");
  const [id, setId] = useState(initialDestination ?? target.id);
  const [model, setModel] = useState(
    chip.vehicle_model ?? "",
  );
  const [plate, setPlate] = useState(
    chip.vehicle_plate ?? "",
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
            ICCID {chip.iccid} · Cliente atual: {chip.client_id ?? "sem vínculo"}. A troca
            preservará o histórico dos envolvidos.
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
        <Select value={id} onValueChange={setId}>
          <SelectTrigger aria-label="Cliente de destino">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Desvincular (sem cliente)</SelectItem>
            <SelectItem value={target.id} disabled={!target.active}>{target.name}</SelectItem>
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
        {chip.status === "cancelado" && <p className="text-sm text-muted-foreground">Vinculação e edição de veículo em chips cancelados: em breve, após atualização do banco.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={m.isPending}>
            Voltar
          </Button>
          <Button
            disabled={m.isPending || (id !== "none" && (chip.status === "cancelado" || (id === target.id && !target.active)))}
            onClick={() => {
              if (id !== "none" && (chip.status === "cancelado" || (id === target.id && !target.active))) return;
              if(id==="none"&&(chip.vehicle_model||chip.vehicle_plate)){setError("Esta linha contém dados de veículo. A desvinculação precisa da atualização do banco para preservá-los.");return;}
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
  const get = useServerFn(customerDetailsFn),
    search = useServerFn(assignmentSearchFn);
  const [page, setPage] = useState(0),
    [q, setQ] = useState(""),
    [chipPage, setChipPage] = useState(0),
    [selected, setSelected] = useState<AssignmentChip | null>(null),
    [destination,setDestination]=useState<string|undefined>(undefined),
    [operation,setOperation]=useState<{chip:ChipRow;action:ChipAction}|null>(null);
  const d = useQuery({
    queryKey: ["customer-details", customer.id, page],
    queryFn: () => get({ data: { id: customer.id, page } }),
  });
  const available = useQuery({
    queryKey: ["assignment-search", q, chipPage],
    queryFn: () => search({ data: { q, page: chipPage } }),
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
                <Button variant="outline" size="sm" disabled={c.status === "cancelado"} onClick={()=>{setDestination(customer.id);setSelected(c);}}>Transferir linha</Button>
                <Button variant="outline" size="sm" onClick={()=>{setDestination("none");setSelected(c);}}>Desvincular linha</Button>
                <Button variant="outline" size="sm" disabled={c.status === "cancelado" || !customer.active} onClick={()=>{setDestination(customer.id);setSelected(c);}}>Editar veículo</Button>
                {allowedActions(c.status).map(action=><Button key={action} variant="outline" size="sm" onClick={()=>setOperation({chip:{...c,activation_deadline:c.activation_deadline??"",carrier_name:"",supplier_name:""},action})}>{ACTION_LABELS[action]}</Button>)}
              </div>
            </div>
          ))}
          <h2 className="mt-3 font-semibold">Vincular chip disponível / trocar cliente</h2>
          <Input
            aria-label="Buscar chip para vínculo"
            placeholder="Linha, ICCID ou IMEI"
            value={q}
            maxLength={100}
            onChange={(e) => {
              setQ(e.target.value);
              setChipPage(0);
            }}
          />
          {available.error && <p className="text-destructive">{available.error.message}</p>}
          {available.data?.rows
            .filter((c) => c.status !== "cancelado" && c.client_id !== customer.id)
            .map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"
              >
                <span className="break-all">
                  {c.msisdn ?? "—"} · {c.iccid} · {c.client_id ? "Já vinculado" : "Disponível"}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!customer.active}
                  onClick={() => {setDestination(customer.id);setSelected(c);}}
                >
                  {c.client_id ? "Transferir para este cliente" : "Vincular linha"}
                </Button>
              </div>
            ))}
          <div className="flex justify-between">
            <Button
              size="sm"
              variant="outline"
              disabled={!chipPage}
              onClick={() => setChipPage((p) => p - 1)}
            >
              Anterior
            </Button>
            <span className="text-sm">Chips · {chipPage + 1}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={!available.data || (chipPage + 1) * 25 >= available.data.total}
              onClick={() => setChipPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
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
      {operation && <ChipActionDialog chip={operation.chip} action={operation.action} onClose={()=>setOperation(null)} onSaved={onSaved}/>}
      {selected && (
        <AssignmentDialog
          chip={selected}
          target={customer}
          initialDestination={destination}
          onClose={() => setSelected(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
