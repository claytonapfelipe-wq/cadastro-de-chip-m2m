import { customerIdentityFn } from "@/lib/api/customers.functions";
import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import { saveCustomerFn, customerDetailsFn } from "@/lib/api/customers.functions";
import { customerSchema, type Customer } from "@/lib/customer-rules";
import { useEdicao } from "@/lib/use-edicao";
import { Users } from "lucide-react";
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
  AssignmentDialog,
  type AssignmentChip,
  CustomerLines,
  type CustomerIdentity,
} from "./CustomerLines";
import { OperationalTimeline } from "./OperationalTimeline";
export function CustomerForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: Customer | null;
  onClose: () => void;
  onSaved: (customer: CustomerIdentity) => void;
}) {
  const save = useServerFn(saveCustomerFn);
  const [f, setF] = useState({
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    name: initial?.name ?? "",
    document: initial?.document ?? "",
    email: initial?.email ?? "",
    phone: initial?.phone ?? "",
  });
  const [error, setError] = useState("");

  // "Tem outro colaborador com este cliente aberto?"
  const edicao = useEdicao("customer", initial?.id ?? null, Boolean(initial));

  const m = useMutation({
    mutationFn: () => save({ data: f }),
    onSuccess: ({ id }) => {
      saveFeedback.success("Cliente salvo.");
      onSaved({ id, name: f.name, document: f.document, active: initial?.active ?? true });
      onClose();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setError(e.message);
    },
  });
  return (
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
          {edicao.outroMexendo && (
            <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertDescription>
                <span className="flex items-start gap-2">
                  <Users className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <strong>{edicao.quem}</strong> está com o cadastro deste cliente aberto agora.
                    Para não refazer o mesmo trabalho, combine com ele ou vá para o próximo cliente.
                  </span>
                </span>
              </AlertDescription>
            </Alert>
          )}
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const v = customerSchema.safeParse(f);
            if (!v.success) {
              saveFeedback.warning("Cliente não salvo. Revise os campos indicados.");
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
          {initial && <CustomerLines customer={initial} onSaved={() => onSaved(initial)} />}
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
export function CustomerDetails({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerIdentity;
  onClose: () => void;
  onSaved: () => void;
}) {
  const get = useServerFn(customerDetailsFn);
  const [page, setPage] = useState(0);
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
          <CustomerLines customer={customer} onSaved={onSaved} />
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
            <span className="text-sm">Histórico · {page + 1}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={!d.data || (page + 1) * 25 >= d.data.totalHistory}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ChipCustomerDetails({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const identity = useServerFn(customerIdentityFn);
  const customer = useQuery({
    queryKey: ["customer-identity", id],
    queryFn: () => identity({ data: { id } }),
  });
  if (customer.data)
    return <CustomerDetails customer={customer.data} onClose={onClose} onSaved={onSaved} />;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ficha do cliente</DialogTitle>
          <DialogDescription>{customer.error?.message ?? "Carregando…"}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}

export function StockAssignment({
  chip,
  onClose,
  onSaved,
}: {
  chip: AssignmentChip;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <AssignmentDialog
      chip={chip}
      transfer={false}
      onClose={onClose}
      onSaved={onSaved}
      createCustomer={(select) => (
        <>
          <Button type="button" variant="outline" onClick={() => setCreating(true)}>
            Cadastrar novo cliente
          </Button>
          {creating && (
            <CustomerForm
              initial={null}
              onClose={() => setCreating(false)}
              onSaved={(customer) => {
                select(customer);
                onSaved();
              }}
            />
          )}
        </>
      )}
    />
  );
}
