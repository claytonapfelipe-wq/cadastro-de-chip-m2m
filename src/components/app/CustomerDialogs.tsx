import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  saveCustomerFn,
  customersFn,
  customerDetailsFn,
  assignmentSearchFn,
  assignChipFn,
  imeiEmUsoFn,
} from "@/lib/api/customers.functions";
import { customerSchema, assignmentSchema, canChangeChipHolder, HOLDER_BLOCKED_MESSAGE, type Customer } from "@/lib/customer-rules";
import { TriangleAlert } from "lucide-react";
import { moneyToInput, formatMoney, parseMoney } from "@/lib/money";
import { useEdicao } from "@/lib/use-edicao";
import { Users } from "lucide-react";
import { formatLocalDate, CHIP_LABELS } from "@/lib/chip-rules";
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
    onSuccess: () => {
      saveFeedback.success("Cliente salvo.");
      onSaved();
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
                  <strong>{edicao.quem}</strong> está com o cadastro deste cliente
                  aberto agora. Para não refazer o mesmo trabalho, combine com ele
                  ou vá para o próximo cliente.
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
          {initial && <CustomerLines customer={initial} onSaved={onSaved}/>}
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
  status: string;
  id: string;
  revision: number;
  client_id: string | null;
  msisdn: string | null;
  iccid: string;
  vehicle_model: string | null;
  vehicle_plate: string | null;
  imei?: string | null;
  sale_cents?: number | null;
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

  // Aviso, não trava: se o IMEI já está em outro chip, a pessoa vê quais são
  // e decide. A regra do sistema é não barrar correção.
  const [imei, setImei] = useState(chip.imei ?? "");
  const [sale, setSale] = useState(moneyToInput(chip.sale_cents));

  // Avisa se outro colaborador está com este mesmo chip aberto.
  const edicao = useEdicao("chip", chip.id);
  const checarImei = useServerFn(imeiEmUsoFn);
  const imeiUso = useQuery({
    queryKey: ["imei-em-uso", imei, chip.id],
    queryFn: () => checarImei({ data: { imei, chip: chip.id } }),
    enabled: imei.replace(/[^0-9]/g, "").length >= 8,
    staleTime: 30_000,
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
          imei,
          sale,
          currentSale: Boolean(chip.sale_cents),
          confirm: true,
        },
      }),
    onSuccess: () => {
      saveFeedback.success("Vínculo do chip salvo.");
      onSaved();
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
        {edicao.outroMexendo && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertDescription>
              <span className="flex items-start gap-2">
                <Users className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>{edicao.quem}</strong> também está com esta linha aberta
                  ({edicao.segundos}s). Se ele estiver vinculando, espere ele
                  terminar ou vá para a próxima para não refazer o mesmo trabalho.
                </span>
              </span>
            </AlertDescription>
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
            <Label htmlFor="chip-imei">IMEI do aparelho</Label>
            <Input
              id="chip-imei"
              value={imei}
              maxLength={32}
              inputMode="numeric"
              placeholder="15 dígitos, se tiver em mãos"
              onChange={(e) => setImei(e.target.value)}
            />
            {imeiUso.data && imeiUso.data.em_uso > 0 && (
              <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertDescription>
                  <span className="flex items-start gap-2">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Este IMEI já está em {imeiUso.data.em_uso}{" "}
                      {imeiUso.data.em_uso === 1 ? "outro chip" : "outros chips"}:{" "}
                      {imeiUso.data.chips
                        .slice(0, 3)
                        .map((c) => c.msisdn ?? c.iccid)
                        .join(", ")}
                      {imeiUso.data.chips.length > 3 ? "…" : ""}. Confira se é o
                      aparelho certo antes de salvar — o sistema não bloqueia.
                    </span>
                  </span>
                </AlertDescription>
              </Alert>
            )}
            <Label htmlFor="chip-sale">
              Valor mensal da venda
              {!chip.sale_cents && <span className="text-destructive"> *</span>}
            </Label>
            <Input
              id="chip-sale"
              value={sale}
              maxLength={20}
              inputMode="decimal"
              placeholder="Ex.: 29,90"
              aria-required={!chip.sale_cents}
              onChange={(e) => setSale(e.target.value)}
              className={!chip.sale_cents && !sale.trim() ? "border-destructive" : undefined}
            />
            <p className="text-xs text-muted-foreground">
              {chip.sale_cents
                ? `Já cadastrado: ${formatMoney(chip.sale_cents)}. Deixe como está ou corrija.`
                : "Sem este valor o lucro não fecha no painel. É obrigatório para vincular."}
            </p>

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
                imei,
                sale,
                currentSale: Boolean(chip.sale_cents),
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
    [selected, setSelected] = useState<AssignmentChip | null>(null);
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
              <Button variant="outline" size="sm" onClick={() => setSelected(c)}>
                Editar veículo
              </Button>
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
            .filter((c) => canChangeChipHolder(c.status))
            .map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"
              >
                <span className="break-all">
                  {c.msisdn ?? "—"} · {c.iccid} · {c.client_id ? "Já vinculado" : "Disponível"}
                </span>
                <span className="text-muted-foreground">Use Editar cliente para vincular com motivo.</span>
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
      {selected && (
        <AssignmentDialog
          chip={selected}
          target={customer}
          onClose={() => setSelected(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
